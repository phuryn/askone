import "server-only";
import { db } from "./db";
import { resolveRoom } from "./rooms";
import { id as uuid, questionBody, roomCode } from "./validation";
import { rateLimit } from "./rate-limit";
import { type Visitor, CookiesRequired, ParticipantBanned, RoomFull, RoomNotOpen, requireVisitor, visitorTokenHash } from "./visitor";
import { participantBanExpiry, participantBanMessage } from "./ban";
import { assistantRequestId, type AssistantParticipantIdentity } from "./participant-identity";
import { parseRoomReference } from "./room-reference";
import { moderationClassifier, moderationContext, moderationStatus } from "./moderation-ai";
import { hasBlocklistedWord } from "./moderation-blocklist";
import { cleanVisibleText } from "./visible-text";

export type ParticipantIdentity = { kind: "visitor"; offer?: unknown } | AssistantParticipantIdentity;

export type ParticipantRefusal =
  | { ok: false; reason: "invalid_room" | "no_room" | "prepared" | "closed" | "invalid_question" | "cookies_required" | "room_full" | "request_conflict"; error: string }
  | { ok: false; reason: "banned"; error: string; bannedUntil: string | null }
  | { ok: false; reason: "rate_limited"; error: string; retryAfter: number };

export type AskStatus = "live" | "waiting" | "not_accepted";
export type AskParticipantResult = ParticipantRefusal |
  { ok: true; roomCode: string; questionId: string; status: AskStatus };

const CLOSED = "This room is closed — the host stopped taking questions.";
const NO_ROOM = "This room isn’t open.";
const PREPARED = "This room hasn’t opened yet.";

function banned(bannedUntil: string | null): ParticipantRefusal {
  return { ok: false, reason: "banned", error: participantBanMessage(bannedUntil), bannedUntil };
}

/** Shared with the other browser mutations that still require a visitor. */
export function participantAdmissionRefusal(cause: unknown): ParticipantRefusal {
  if (cause instanceof CookiesRequired) return { ok: false, reason: "cookies_required", error: "Allow cookies for this site to keep your question yours and count your vote once." };
  if (cause instanceof ParticipantBanned) return banned(cause.expiresAt);
  if (cause instanceof RoomFull) return { ok: false, reason: "room_full", error: "This room is full — it has reached the number of people the plan allows." };
  if (cause instanceof RoomNotOpen) return { ok: false, reason: "closed", error: CLOSED };
  throw cause;
}

/** Admission is deferred until the room and question have been validated.
 * The browser alone reads a cookie and can count an offer admission. */
async function admitParticipant(roomId: string, code: string, identity: ParticipantIdentity): Promise<Visitor | ParticipantRefusal> {
  try {
    if (identity.kind === "visitor") return await requireVisitor(roomId, code, identity.offer);
    const { data, error } = await db().rpc("join_room", { p_room_id: roomId, p_token_hash: identity.tokenHash });
    if (error) {
      if (error.message.includes("participant_banned")) return banned(participantBanExpiry(error.message));
      if (error.message.includes("room_full")) throw new RoomFull();
      if (error.message.includes("room_not_open")) throw new RoomNotOpen();
      throw error;
    }
    if (!data) throw new RoomNotOpen();
    return { id: data.id, displayName: data.display_name, tokenHash: identity.tokenHash };
  } catch (cause) {
    return participantAdmissionRefusal(cause);
  }
}

/** The single write path for questions. Browser transport checks origin before
 * calling this; assistant transport must authenticate before deriving identity. */
export async function askParticipantQuestion(
  identity: ParticipantIdentity, room: string, question: string, requestId?: string,
): Promise<AskParticipantResult> {
  // Keep the browser's original code validation (including its throw).
  const reference = identity.kind === "visitor" ? { ok: true as const, code: roomCode.parse(room) } : parseRoomReference(room);
  if (!reference.ok) return reference;
  const resolved = await resolveRoom(reference.code);
  if (!resolved) return { ok: false, reason: "no_room", error: NO_ROOM };
  if (resolved.room.status !== "open") return resolved.room.status === "prepared"
    ? { ok: false, reason: "prepared", error: PREPARED }
    : { ok: false, reason: "closed", error: CLOSED };

  const parsed = questionBody.safeParse(question);
  if (!parsed.success) return { ok: false, reason: "invalid_question", error: "A question is between 1 and 300 characters." };
  const visitor = await admitParticipant(resolved.room.id, resolved.room.code, identity);
  if ("error" in visitor) return visitor;
  const limited = await rateLimit(resolved.workspace.id, visitor.tokenHash, "ask", 12);
  if (limited) return { ok: false, reason: "rate_limited", ...limited };

  // The ask and any automatic upvote land in one transaction. Replays use the
  // existing SQL receipt and the same moderation claim as the first attempt.
  const { data, error } = await db().rpc("ask_question", {
    p_room_id: resolved.room.id,
    p_participant_id: visitor.id,
    p_body: parsed.data,
    p_request_id: identity.kind === "visitor" ? uuid.parse(requestId) : assistantRequestId(identity, resolved.room.id, requestId),
    p_ai_allowance: resolved.room.moderation === "ai" ? resolved.room.ai_question_allowance ?? undefined : undefined,
  });
  if (error) {
    if (error.message.includes("participant_banned")) return banned(participantBanExpiry(error.message));
    if (error.message.includes("room_not_open") || error.message.includes("question_not_in_room")) return { ok: false, reason: "closed", error: CLOSED };
    if (error.message.includes("request_conflict")) return { ok: false, reason: "request_conflict", error: "This retry differs from the original question. Edit it and try again." };
    throw error;
  }

  let status: string | undefined = data?.status;
  if (data?.status === "pending" && data.moderation_source === "ai" && !data.ai_decided_at) {
    const args = { p_room_id: resolved.room.id, p_question_id: data.id };
    const claim = await db().rpc("claim_ai_moderation", {
      ...args, p_skip_provider: hasBlocklistedWord(parsed.data),
    });
    if (claim.error) throw claim.error;
    const dispatch = claim.data[0];
    status = dispatch?.status;
    if (dispatch?.claim_id) {
      const decision = await db().rpc("finish_ai_moderation_claim", {
        ...args,
        p_claim_id: dispatch.claim_id,
        ...await questionVerdict(resolved.room, parsed.data),
      });
      // A moderator may delete the question during classification. The RPC
      // checks under the room lock, so the lost question needs no retry.
      if (decision.error && (decision.error.code !== "P0002" || decision.error.message !== "question_not_moderatable")) {
        throw decision.error;
      }
      status = decision.data?.status;
    }
  }

  return {
    ok: true, roomCode: resolved.room.code, questionId: data.id,
    status: status === "pending" ? "waiting" : status === "approved" || status === "answered" ? "live" : "not_accepted",
  };
}

/** New asks and a host's review of the waiting queue send the same bounded
 * context and cleaned question to the classifier. */
export async function questionVerdict(room: { name: string; description: string | null }, question: string) {
  const result = await moderationClassifier().classify({
    room: cleanVisibleText(room.name),
    description: moderationContext(room.description === null ? null : cleanVisibleText(room.description)),
    question,
  });
  return {
    ...(result.kind !== "unavailable" ? { p_status: moderationStatus(result) } : {}),
    ...(result.kind === "answered" ? { p_model: result.model, p_probability: result.probability } : {}),
  };
}

export const MAX_MY_QUESTIONS = 100;
export type MyQuestion = {
  id: string;
  text: string;
  status: AskStatus | "answered";
  votes: number;
  answer: string | null;
  createdAt: string;
  answeredAt: string | null;
};
export type MyQuestionsResult = ParticipantRefusal |
  { ok: true; roomCode: string; questions: MyQuestion[]; truncated: boolean };

/** A direct, bounded read of the asker's own visible rows. As in the phone's
 * active and answered feeds, a person's hide removes the row and a model's
 * hide leaves it visible only to the asker. No join or rate-limit spend. */
export async function getMyQuestions(identity: ParticipantIdentity, room: string): Promise<MyQuestionsResult> {
  const reference = parseRoomReference(room);
  if (!reference.ok) return reference;
  const resolved = await resolveRoom(reference.code);
  if (!resolved) return { ok: false, reason: "no_room", error: NO_ROOM };
  const empty = { ok: true as const, roomCode: resolved.room.code, questions: [], truncated: false };
  if (resolved.room.status === "prepared") return empty;
  const hash = identity.kind === "visitor" ? await visitorTokenHash() : identity.tokenHash;
  if (!hash) return empty;

  // Filter the active ban in the same snapshot as the questions, including
  // when a room has moved into an organization since resolveRoom.
  const { data, error } = await db().from("questions")
    .select(`id,body,status,vote_count,answer_body,unpublished_email_reply,created_at,marked_answered_at,
      participants!questions_participant_id_fkey!inner(),
      rooms!questions_room_id_fkey!inner(workspaces!rooms_workspace_id_fkey!inner(participant_bans()))`)
    .eq("room_id", resolved.room.id).eq("participants.room_id", resolved.room.id).eq("participants.token_hash", hash)
    .eq("rooms.code", reference.code).neq("rooms.status", "prepared")
    .eq("rooms.workspaces.participant_bans.token_hash", hash)
    .gt("rooms.workspaces.participant_bans.expires_at", "now")
    .is("rooms.workspaces.participant_bans", null)
    .or("status.in.(pending,approved,answered),and(status.eq.hidden,moderation_source.eq.ai)")
    .order("created_at", { ascending: false }).order("id").limit(MAX_MY_QUESTIONS + 1);
  if (error) throw error;

  return {
    ...empty, truncated: data.length > MAX_MY_QUESTIONS,
    questions: data.slice(0, MAX_MY_QUESTIONS).map(row => ({
      id: row.id, text: row.body, votes: row.vote_count, answer: row.unpublished_email_reply ? null : row.answer_body,
      status: row.status === "answered" ? "answered" : row.status === "approved" ? "live" : row.status === "pending" ? "waiting" : "not_accepted",
      createdAt: row.created_at, answeredAt: row.status === "answered" ? row.marked_answered_at : null,
    })),
  };
}
