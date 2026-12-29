import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { demoRoomCode } from "./demo-config";
import { currentMembershipRole } from "./organization-service";
import { scheduledEntitlements } from "./api-entitlements";
import { isRepeatingSession, timeZoneForRoom, type SessionSchedule } from "./room-schedule";
import { answerTransport } from "./answer-mail/transport";
import { answerCounts, type AnswerCounts } from "./answer-mail/send";
import { storedBrandScale, type BrandScale } from "./brand-scale";
import {
  hasPermission,
  requireWorkspaceAccess,
  roleInWorkspace,
  type Caller,
  type Role,
  type WorkspaceRef,
} from "./authz";
import { db } from "./db";
import type { Tables } from "./database.types";
import { env } from "./env";
import { parseCursor, parseEarlierCursor, parseHistoryCursor, rankBefore, takesRank, type FeedCursor, type FeedOptions, type MemberFeedView, type PhoneFeedView, type PublicFeedView } from "./feed";
import { dayLabel, elapsedLabel, purgeLabel } from "./format";
import { MAX_PREPARED_ROOMS } from "./limits";
import { listSurveys } from "./member-surveys";
import { roomReportForRoom } from "./member-room-report";
import { publicTimer, type ConsoleTimer, type QuestionTimer, type TimedQuestion, type TimerVote } from "./question-timer";
import type { RoomReport } from "./room-report";
import { toPublicSurvey, toSharedSurvey, type PublicSurvey, type Survey } from "./surveys";
import { ROOM_PAGE_SIZE, type AudienceRoomView, type FeedKey, type FeedRead, type ParticipantWaitingState, type SharedFeedRow } from "./room-feed";
import { FREE, type Entitlements } from "./plan";
import { currentCaller, currentEntitlements } from "./session";
import { readSignupSource, SIGNUP_SOURCE_HEADER, UNKNOWN_SIGNUP_SOURCE } from "./signup-source";
import { visitorTokenHash } from "./visitor";
import { memberBrand } from "./workspace-brand";

/* ═══════════════════════════════════════════════════════════════════════════
   The data seam. The screens know these types and these functions, and nothing
   else about where data comes from.

   `resolveRoom` is the `resolve<Thing>(publicId)` of `AGENTS.md § 1.1`: a room
   and its owning workspace, from the URL. Every member-side read goes through
   `requireWorkspaceAccess`. No route in the app reads a Clerk claim.
   ═══════════════════════════════════════════════════════════════════════════ */

/** `§ 2.8` — a question's status.
 *
 *  - `pending` — asked in a moderated room, waiting for a moderator. Visible to
 *    the moderators of the owning workspace and to its asker on their Live
 *    view. No other participant may see it.
 *  - `approved` — on the queue.
 *  - `answered` — dealt with; out of the ranking, keeps its place in the room.
 *  - `hidden` — rejected, or taken down with a ban. Human-hidden rows reach no
 *    screen; an AI rejection reaches only its asker and the recovery queue. */
export type QuestionStatus = "pending" | "approved" | "hidden" | "answered";
export type RoomStatus = "prepared" | "open" | "closed";
export type ModerationMode = "none" | "manual" | "ai";

export type Question = {
  id: string;
  /** Plain text, ≤ 300 characters. Rendered as text, never as markup. */
  text: string;
  /** The host's optional plain-text answer, visible wherever this question is. */
  answer: string | null;
  /** When marked answered, if known. Open questions have no answer age. */
  answeredAt: string | null;
  votes: number;
  status: QuestionStatus;
  moderationSource?: "person" | "ai";
  pinned: boolean;
  /** The asker's display name, if they set one. Never an identity. */
  byName: string | null;
  /** This visitor asked it. */
  mine: boolean;
  /** This visitor has already upvoted it. */
  voted: boolean;
  /** When it was asked — what the "Recent" tab orders by. */
  createdAt: string;
  /** The asker's participant row, so a moderator can ban them. Member-side
   *  only: the public view leaves it null rather than handing every phone in
   *  the room a handle on everyone else. */
  participantId: string | null;
};

export type Room = {
  /** The internal id. Member controls act on it; it is never a public id. */
  id: string;
  /** The unguessable public id in the URL. */
  code: string;
  name: string;
  /** An optional, multi-line note an admin sets on the prepared console
   *  — null until one is written. Host-only for now: nothing
   *  asked for it on the participant or projector screens yet. */
  description: string | null;
  status: RoomStatus;
  /** Participants active in the last five minutes, and the admission cap. */
  here: number;
  /** Null until the first opening stamps the admission allowance. */
  cap: number | null;
  questionCount: number;
  /** Questions waiting for a moderator. */
  waiting: number;
  /** Questions already dealt with, shown in their own member-console view. */
  answered: number;
  moderation?: ModerationMode;
  /** New questions are held for a moderator. A host can change this rule;
   * disabling it confirms and atomically approves the current pending set. */
  moderated: boolean;
  /** How long the room has been open; a prepared room has no elapsed time. */
  openFor: string | null;
  createdAt: string;
  openedAt: string | null;
  /** The saved occurrence and its host-selected IANA time zone. */
  nextAutoOpenAt?: string | null;
  startsAt: string | null;
  startsTz: string | null;
  /** Live rows need this for Close. The console uses its later settings read. */
  repeating?: boolean;
  closedOn: string | null;
  closedAt: string | null;
  /** A closed room's deletion, `purgeLabel` of its `purge_after`: "deleted in
   *  24 days". Null for an open, prepared, repeating or configured demo room. */
  purgeNote: string | null;
  joinedTotal: number | null;
  currentSessionId?: string | null;
  sessionTimeZone?: string;
};

/** What one visitor sees of a room. */
/** The projector's read: a room and the questions the whole hall may see. No
 *  visitor, so no name and nothing waiting — neither means anything on a wall. */
export type PublicRoom = Pick<Room, "code" | "name" | "status" | "here" | "cap" | "questionCount" | "moderated" | "openFor" | "closedOn" | "startsAt" | "startsTz"> & {
  branded: boolean;
  brand: BrandScale | null;
  logoKey?: string | null;
  sessionStartedAt?: string | null;
  voteLimit?: number | null;
  nextAutoOpenAt?: string | null;
};

export type ProjectorView = {
  timer?: TimedQuestion;
  room: PublicRoom;
  questions: Question[];
  upNextId: string | null;
  heldQuestions?: Question[];
  /** Compatibility projection of the legacy singular snapshot key. */
  survey: PublicSurvey | null;
  /** Every live survey, or the existing latest-public-close fallback. */
  surveys: PublicSurvey[];
};

export type PresenterView = ProjectorView & {
  timing?: {
    organization: string;
    sessionId: string;
    minutes: number;
    startedMinutes: number | null;
    nextQuestionId: string | null;
  };
};

export type RoomView = {
  timer?: TimedQuestion;
  room: PublicRoom;
  /** Compatibility projection of the legacy singular snapshot key. */
  survey: PublicSurvey | null;
  /** Every live survey, or the existing latest-public-close fallback. */
  surveys: PublicSurvey[];
  nextCursor: string | null;
  questions: Question[];
  /** Public answered-history count, computed before the current page limit. */
  answeredCount: number;
  /** Their display name, or null while they are a guest. */
  visitorName: string | null;
  /** This request returned a verified cookie. Admission is per room and happens on a write. */
  hasVisitorCookie: boolean;
  /** They have been banned from this workspace's rooms: the queue is not
   *  theirs to read and nothing on it is theirs to act on. */
  banned: boolean;
  /** Active database expiry for the participant-facing temporary-ban copy. */
  banExpiresAt: string | null;
  /** Active workspace-wide expiry for this visitor's display-name control. */
  nameBlockedUntil: string | null;
  /** Their own question is waiting for a moderator. */
  waitingOnModeration: number;
};

/** The member's own view of one room — no visitor, no votes of their own, and
 *  it works whether the room is open or closed. */
export type HostRoomView = {
  timing?: ConsoleTimer;
  readyAnswers?: AnswerCounts;
  /** Omitted entirely when unavailable. Never part of a phone or wall DTO. */
  answersByEmail?: boolean;
  discussion?: import("./room-discussion").DiscussionSettings;
  nextSession?: SessionSchedule;
  emailQueueEnabled: boolean;
  brand: BrandScale | null;
  room: Room;
  surveys: Survey[];
  report: RoomReport | null;
  nextCursor: string | null;
  questions: ConsoleQuestion[];
  aiRejectedQuestions: Question[];
  aiRejectedCount: number;
  roomRejectedCount?: number;
  earlier?: EarlierPage;
  questionSnapshot: string | null;
  upNextId: string | null;
  aiReviewProgress: import("./moderation-copy").AiReviewProgress | null;
  aiModerationPaused: boolean;
  /** The close email's receipt, read only for an administrator's closed console. */
  closeReceipt: { status: string; recipient_hash: string } | null;
  reminder?: "sent" | "unsent";
  /** Described from the workspace that owns *this room* — not from whichever
   *  one the caller has active, which may be a different one entirely. It
   *  carries what this caller may do here: an admin closes and reopens, a
   *  moderator only moderates (`docs/permissions.md`). */
  workspace: WorkspaceView;
};

export type WorkspaceView = {
  /** The Clerk organization id this screen was rendered for. Used to bind
   *  client-triggered reads and writes to the loaded organization; never authority. */
  organization: string;
  /** The organization's name is read from Clerk at render time by
   *  `<OrganizationSwitcher />` (`§ 1.5`), so this is only the bar's label. */
  label: string;
  plan: string;
  /** How many active rooms this workspace may have at once.
   *  The screen uses them to explain the limit; the database enforces it. */
  activeRoomLimit: number;
  participantCap: number;
  /** **Screens must not branch on it.** A role is one step removed from what a
   *  screen actually needs: the mapping from role to capability belongs in
   *  `authz.ts`, in one place, so a component asking "is this an admin?" is a
   *  component that will disagree with the server the day a permission moves.
   *  Ask what the caller may *do* — the two fields below. */
  role: Role;
  /** What this caller may do here, resolved from permissions rather than from
   *  the role that happens to grant them (`docs/permissions.md`: routes check
   *  permissions, never roles). */
  canManage: boolean;
  canTokens: boolean;
  /** `billing:manage`: billing controls, including Invoices when enabled. */
  canBilling: boolean;
  invoicesEnabled: boolean;
  canModerate: boolean;
  canSurvey: boolean;
  /** `participant:ban` is its own permission, not a shade of moderating. The
   *  two coincide in today's roles, which is exactly how a screen gets away
   *  with asking the wrong question until the day they part (`2026-09-16`). */
  canBan: boolean;
};

type RoomRow = Pick<Tables<"rooms">,
  "id" | "code" | "name" | "description" | "status" | "moderated" | "moderation" | "ai_question_allowance" | "participant_cap" |
  "ai_review_batch" |
  "opened_at" | "closed_at" | "purge_after" | "workspace_id" |
  "created_at" | "starts_at" | "starts_tz" | "current_session_id" | "schedule_auto_open" |
  "session_time_zone" | "prepare_creation_start"
> & { question_minutes?: number | null };

type Stats = {
  here_now: number | null;
  session_joined_total: number | null;
  session_question_count: number | null;
  session_waiting_count: number | null;
  session_answered_count: number | null;
};

const ROOM_COLUMNS =
  "id, code, name, description, status, participant_cap, moderated, moderation, ai_question_allowance, ai_review_batch, opened_at, closed_at, purge_after, workspace_id, created_at, starts_at, starts_tz, current_session_id, schedule_auto_open, session_time_zone, prepare_creation_start";

const WORKSPACE_COLUMNS = "id, kind, clerk_org_id";

/* ── workspaces ─────────────────────────────────────────────────────────── */

export async function requestSignupSource() {
  return readSignupSource(new URLSearchParams((await headers()).get(SIGNUP_SOURCE_HEADER) ?? ""));
}

/** The workspace the caller is acting in: their active organization's, created
 *  on first sight. This is the only place in the app that writes a Clerk id
 *  into the database (`§ 1.1`).
 *
 *  Null when the session has no organization. Under Clerk's *Membership
 *  required* mode that is barely reachable — a session that has not chosen one
 *  is *pending*, which `auth()` already treats as signed out — but it is a
 *  configuration a person can change, so it returns null rather than inventing
 *  a workspace nobody is a member of.
 *
 *  Note what this is *not*: it never decides who owns a room. A room is
 *  resolved from its code, and membership is checked against the workspace that
 *  owns *it* — the active organization is where the caller is standing, not
 *  what they are looking at. */
export async function callerWorkspace(caller: Caller, origin: "web" | "mcp_oauth" = "web"): Promise<WorkspaceRef | null> {
  if (!caller.orgId) return null;
  const orgId = caller.orgId;

  const existing = await db()
    .from("workspaces")
    .select(WORKSPACE_COLUMNS)
    .eq("clerk_org_id", orgId)
    .maybeSingle();

  if (existing.error) throw existing.error;
  if (existing.data) return existing.data;

  // An old browser session must not recreate a just-erased workspace.
  // The OAuth path already checks live membership before calling us.
  if (origin === "web" && env().CLERK_WEBHOOK_SIGNING_SECRET &&
      !await currentMembershipRole(orgId, caller.userId)) return null;

  // The proxy derives these labels from the /rooms URL before any render
  // begins. Whichever render first creates the workspace sees that input.
  const source = origin === "web" ? await requestSignupSource() : null;
  const labels = source ?? UNKNOWN_SIGNUP_SOURCE;
  const created = await db().rpc("create_organization_workspace", {
    p_org_id: orgId, p_origin: origin,
    p_utm_source: labels.utm_source, p_utm_medium: labels.utm_medium,
    p_utm_campaign: labels.utm_campaign, p_referrer_domain: labels.referrer_domain,
    p_landing_path: labels.landing_path,
  });

  if (created.data) {
    const { id, kind, clerk_org_id } = created.data;
    return { id, kind, clerk_org_id };
  }

  // Two first requests at once: the unique index decided, so read the winner.
  const raced = await db()
    .from("workspaces")
    .select(WORKSPACE_COLUMNS)
    .eq("clerk_org_id", orgId)
    .single();
  if (raced.data) return raced.data;

  throw created.error ?? raced.error ?? new Error("workspace_unavailable");
}

/** The signed-in caller, the workspace they are acting in, and what their plan
 *  allows. Null when nobody is signed in — `proxy.ts` keeps unauthenticated
 *  requests off member routes, and this is the server-side half that never
 *  trusts that. The page and viewport share the result within one render. */
export const currentWorkspace = cache(async (): Promise<{
  caller: Caller;
  workspace: WorkspaceRef;
  entitlements: Entitlements;
  view: WorkspaceView;
} | null> => {
  const caller = await currentCaller();
  if (!caller) return null;

  const workspace = await callerWorkspace(caller);
  if (!workspace) return null;

  const role = roleInWorkspace(workspace, caller);
  // An organization member whose Clerk role maps to nothing is not a member of
  // this workspace as far as the product is concerned.
  if (!role) return null;

  const entitlements = await currentEntitlements();

  return {
    caller,
    workspace,
    entitlements,
    view: workspaceView(workspace, caller, entitlements, role),
  };
});

/** A dashboard visit uses the same verified organization features already
 * read for its plan and branding. SQL finds every due room before paging. */
export async function openDueRoomsForList(current: NonNullable<Awaited<ReturnType<typeof currentWorkspace>>>) {
  requireWorkspaceAccess(current.workspace, current.caller, "room:read");
  if (current.workspace.kind !== "organization") return;
  const { entitlements } = current;
  const { error } = await db().rpc("open_due_workspace_rooms", {
    p_workspace_id: current.workspace.id, p_demo_code: demoRoomCode() ?? "",
    p_participant_cap: entitlements.participantCap,
    p_branding: entitlements.branding, p_ai_allowance: entitlements.aiQuestionLimit,
  });
  if (error) throw error;
}

/* ── the workspace's rooms ──────────────────────────────────────────────── */

/** Every room the workspace owns, grouped by its actual lifecycle state.
 *
 *  A moderator sees exactly this list and no other workspace's — `room:read`
 *  is the permission, and the query is scoped to the workspace it was checked
 *  against (`prompts/007`). */
export async function listRooms(after: string | null = null, resolved?: NonNullable<Awaited<ReturnType<typeof currentWorkspace>>>): Promise<{
  lastAnswersByEmail?: boolean;
  nextCursor: string | null;
  open: Room[];
  prepared: Room[];
  reopening: Room[];
  closed: Room[];
  closedCount: number;
  workspace: WorkspaceView;
} | null> {
  const current = resolved ?? await currentWorkspace();
  if (!current) return null;

  requireWorkspaceAccess(current.workspace, current.caller, "room:read");

  // Legacy reservations can still open above the plan limit. Show every holder.
  const openQuery = db().from("rooms").select(`${ROOM_COLUMNS}, schedule_repeat`)
    .eq("workspace_id", current.workspace.id).eq("status", "open")
    .order("opened_at", { ascending: false }).order("id", { ascending: false });
  const preparedQuery = db().from("rooms").select(ROOM_COLUMNS)
    .eq("workspace_id", current.workspace.id).eq("status", "prepared")
    .order("starts_at", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(MAX_PREPARED_ROOMS);
  // Keep every automatic reopening visible even on a later page of history.
  const reopeningQuery = db().from("rooms").select(ROOM_COLUMNS)
    .eq("workspace_id", current.workspace.id).eq("status", "closed").eq("schedule_auto_open", true)
    .order("starts_at").order("id");
  let closedQuery = db().from("rooms").select(ROOM_COLUMNS)
    .eq("workspace_id", current.workspace.id).eq("status", "closed").eq("schedule_auto_open", false)
    .order("closed_at", { ascending: false }).order("id", { ascending: false }).limit(51);
  const cursor = parseHistoryCursor(after);
  if (cursor) closedQuery = closedQuery.or(`closed_at.lt.${cursor.closedAt},and(closed_at.eq.${cursor.closedAt},id.lt.${cursor.id})`);
  const closedCountQuery = db().from("rooms").select("id", { count: "exact", head: true })
    .eq("workspace_id", current.workspace.id).eq("status", "closed").eq("schedule_auto_open", false);
  const [opened, upcoming, history, closedTotal, scheduled, preference] = await Promise.all([
    openQuery, preparedQuery, closedQuery, closedCountQuery, reopeningQuery,
    current.view.canManage && env().ANSWER_FOLLOWS === "on"
      ? db().from("workspaces").select("last_answers_by_email").eq("id", current.workspace.id).single()
      : null,
  ]);
  if (preference?.error) throw preference.error;
  if (opened.error) throw opened.error;
  if (upcoming.error) throw upcoming.error;
  if (history.error) throw history.error;
  if (scheduled.error) throw scheduled.error;
  if (closedTotal.error) throw closedTotal.error;
  const historyRows = history.data ?? [];
  const nextCursor = historyRows.length > 50 ? JSON.stringify({ closedAt: historyRows[49].closed_at, id: historyRows[49].id }) : null;
  const rows = [...(opened.data ?? []), ...(upcoming.data ?? []), ...scheduled.data, ...historyRows.slice(0, 50)] as RoomRow[];
  const stats = await statsFor(rows.filter((r) => r.status !== "prepared").map((r) => r.id));
  const now = new Date();

  const open = (opened.data ?? []).map(r => ({
    ...toRoom(r, stats.get(r.id), now),
    repeating: isRepeatingSession(r.starts_at, r.schedule_repeat),
  }));
  const prepared = rows.filter((r) => r.status === "prepared").map((r) => toRoom(r, undefined, now));
  const reopening = scheduled.data.map(r => toRoom(r, stats.get(r.id), now));
  const closed = rows
    .filter((r) => r.status === "closed" && !r.schedule_auto_open)
    .map((r) => toRoom(r, stats.get(r.id), now));

  return { open, prepared, reopening, closed, closedCount: closedTotal.count ?? 0, nextCursor, workspace: current.view,
    ...(preference && { lastAnswersByEmail: preference.data.last_answers_by_email ?? false }) };
}

/* ── the public room page ───────────────────────────────────────────────── */

/** A room and its owning workspace, from the code in the URL, in any lifecycle state.
 *
 *  Closing a room stops *participation*, not the link: the questions stay
 *  readable and the host can reopen (`AGENTS.md § 2.8`, revised `2026-08-27`).
 *  A code that belongs to no room still 404s, so guessing tells you nothing. */
export async function resolveRoom(
  code: string,
): Promise<{ room: RoomRow; workspace: WorkspaceRef } | null> {
  const { data, error } = await db()
    .from("rooms")
    .select(ROOM_WITH_WORKSPACE)
    .eq("code", code.toUpperCase())
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  return withWorkspace(data as unknown as RoomWithWorkspace);
}

/** The same room, by id, in any lifecycle state — for a member acting on their own
 *  workspace's room. Never reachable from a public URL. */
export async function resolveRoomById(
  id: string,
): Promise<{ room: RoomRow; workspace: WorkspaceRef } | null> {
  const { data, error } = await db().from("rooms").select(ROOM_WITH_WORKSPACE).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;

  return withWorkspace(data as unknown as RoomWithWorkspace);
}

/* The room and its owning workspace in one request. They were two sequential
   reads, and every member page and Server Action starts here, so the second
   one was a full database round trip on the critical path of each of them —
   measured at 0.2–0.4s a call from production's functions (`2026-09-25`).
   The embed names its foreign key: PostgREST will not guess (`AGENTS.md § 1.4`). */
const ROOM_WITH_WORKSPACE = `${ROOM_COLUMNS}, question_minutes, workspace:workspaces!rooms_workspace_id_fkey(${WORKSPACE_COLUMNS})`;
type RoomWithWorkspace = RoomRow & { workspace: WorkspaceRef | null };

function withWorkspace({ workspace, ...room }: RoomWithWorkspace) {
  // `workspace_id` is not null and cascades, so a room without one is a broken
  // database, not a not-found; the old separate read threw here too.
  if (!workspace) throw new Error(`Room ${room.id} has no workspace.`);
  return { room: room as RoomRow, workspace };
}

type ScheduledRoom = Pick<RoomRow, "id" | "code" | "status" | "purge_after" | "starts_at" | "schedule_auto_open">;

/** The page already has the schedule. Only a due organization room spends a
 * billing lookup and asks SQL to make the transition at the saved instant. */
export async function openScheduledRoom({ room, workspace }: { room: ScheduledRoom; workspace: WorkspaceRef }) {
  const now = Date.now();
  const { starts_at: startsAt } = room;
  if (!room.schedule_auto_open || !startsAt || Date.parse(startsAt) > now
    || (room.status === "closed" && room.purge_after && Date.parse(room.purge_after) <= now)
    || workspace.kind !== "organization" || !workspace.clerk_org_id || room.code === demoRoomCode()) return null;
  const entitlements = await scheduledEntitlements(workspace.clerk_org_id);
  const occurrence = {
    p_workspace_id: workspace.id, p_room_id: room.id, p_expected_start: startsAt, p_demo_code: demoRoomCode() ?? "",
  };
  if (!entitlements) console.warn("Scheduled opening could not read billing", room.id);
  const { data, error } = entitlements
    ? await db().rpc("open_due_room", {
      ...occurrence, p_participant_cap: entitlements.participantCap,
      p_branding: entitlements.branding, p_ai_allowance: entitlements.aiQuestionLimit,
    })
    : await db().rpc("open_due_room_with_saved_caps", {
      ...occurrence, p_free_participant_cap: FREE.participantCap, p_free_ai_allowance: FREE.aiQuestionLimit,
    });
  if (error) throw error;
  return data?.id ? data : null;
}

/** What this visitor sees of the room behind a code.
 *
 *  Live contains approved questions and this visitor's own pending rows;
 *  Answered contains public answered history. Neither view can return another
 *  visitor's pending row (`AGENTS.md § 2.6`). */
export async function roomView(code: string, options: FeedOptions = { sort: "top", cursor: null }, view: PublicFeedView = "audience"): Promise<RoomView | null> {
  return (await publicSnapshot(code, await visitorTokenHash(), options, 50, view))?.view ?? null;
}

/** What the wall shows. Deliberately **not** `roomView`.
 *
 *  `roomView` reads the participant cookie, because a person on their own phone
 *  is shown their own waiting question — that is `§ 2.6`, and it is right
 *  there: they need to know it arrived. The projector is not a phone. It is the
 *  screen at the front of the hall, and the browser driving it may well hold a
 *  participant cookie, because the host joined their own room from it to check
 *  something. When it did, the host's own pending question appeared on the
 *  wall: moderation defeated by the person it was protecting.
 *
 *  So this passes no visitor at all and the query falls to
 *  `.in("status", PUBLIC_STATUSES)` — approved and answered, nothing else, for
 *  everybody. The projector shows what the room has agreed to show.
 *  (`2026-09-04`.) */
export async function projectorView(code: string): Promise<ProjectorView | null> {
  return (await wallSnapshot(code, true))?.view ?? null;
}

/** The presenter authorizes the room before calling this. The same wall feed
 * and slot budget apply, but its poll never runs the demo's lazy reset. */
export async function presenterSnapshot(
  { room, workspace }: { room: Pick<RoomRow, "id" | "code" | "question_minutes">; workspace: WorkspaceRef },
  held: string[] = [],
): Promise<PresenterView | null> {
  const { code, id: roomId, question_minutes: minutes } = room;
  const snapshot = await wallSnapshot(code, false);
  if (!snapshot) return null;
  const { sessionId } = snapshot;
  const view: PresenterView = snapshot.view;
  if (minutes && sessionId && view.room.status === "open" && code !== demoRoomCode()
    && workspace.kind === "organization" && workspace.clerk_org_id) {
    // The wall already has the Top prefix, before any presenter hold.
    const next = view.questions.find(q => q.status === "approved" && q.id !== view.timer?.questionId);
    let startedMinutes = null;
    if (view.timer) {
      const { data, error } = await db().from("question_timers").select("started_minutes")
        .eq("room_id", roomId).eq("round_id", view.timer.roundId).maybeSingle();
      if (error) throw error;
      // A replacement round raced this snapshot. Never offer its duration on the old one.
      if (data) startedMinutes = data.started_minutes;
    }
    view.timing = { organization: workspace.clerk_org_id, sessionId, minutes, startedMinutes, nextQuestionId: next?.id ?? null };
  }
  const missing = held.filter(id => !view.questions.some(q => q.id === id));
  if (missing.length === 0 || !sessionId || view.room.status === "prepared") return view;
  // A row can fall off the prefix after a vote or a new pin. Read only the
  // requested public rows in the authorized room before dropping its slot.
  const { data, error } = await db().from("questions")
    .select("id,body,status,pinned,vote_count,created_at,answer_body,unpublished_email_reply,marked_answered_at,participants!questions_participant_id_fkey(display_name)")
    .eq("room_id", roomId).eq("session_id", sessionId).in("id", missing).in("status", ["approved", "answered"]);
  if (error) throw error;
  return { ...view, heldQuestions: data.map(q => ({
    id: q.id, text: q.body, status: q.status as QuestionStatus,
    pinned: q.pinned, votes: q.vote_count, createdAt: q.created_at,
    answer: q.unpublished_email_reply ? null : q.answer_body, answeredAt: q.status === "answered" ? q.marked_answered_at : null,
    byName: q.participants?.display_name ?? null, mine: false, voted: false, participantId: null,
  })) };
}

async function wallSnapshot(code: string, resetDemo: boolean): Promise<{ view: ProjectorView; sessionId: string | null } | null> {
  const snapshot = await publicSnapshot(code, null, { sort: "top", cursor: null }, 8, undefined, resetDemo);
  if (!snapshot) return null;
  const { room, questions, survey, surveys } = snapshot.view;
  return { sessionId: snapshot.sessionId, view: {
    room, timer: snapshot.view.timer, upNextId: snapshot.upNextId,
    questions: surveys.length > 0 ? questions.slice(0, 5) : questions, survey, surveys,
  } };
}

/** One room, for a member of the workspace that owns it. Resolve the room from
 *  the code, find the workspace, then check membership of *that* workspace — a
 *  room belonging to someone else is a 404, exactly like a code that is not a
 *  room.
 *
 *  A moderator gets here too: `room:read` is what the screen needs, and the
 *  controls it renders are gated separately on `room:manage`. */
export async function hostRoomView(code: string, options: FeedOptions = { sort: "top", cursor: null },
  view: MemberFeedView = "moderate"): Promise<HostRoomView | null> {
  let resolved = await resolveRoom(code);
  if (!resolved) return null;

  const caller = await currentCaller();
  if (!caller) return null;

  const role = roleInWorkspace(resolved.workspace, caller);
  if (!role || !hasPermission(resolved.workspace, caller, "room:read")) return null;
  if (view === "answered" && !hasPermission(resolved.workspace, caller, "question:moderate")) return null;

  const scheduled = await openScheduledRoom(resolved);
  if (scheduled) resolved = { room: scheduled, workspace: resolved.workspace };
  const { room, workspace } = resolved;
  const prepared = roomStatus(room.status) === "prepared";
  const closed = room.status === "closed";
  const canSurvey = hasPermission(resolved.workspace, caller, "survey:manage");
  // The ordinary member feed retains its existing room:read scope, including
  // participant IDs used by independently authorized participant:ban controls.
  // Only the explicit audience view narrows that data before pagination.
  const moderate = view !== "audience";
  const timed = !closed && !prepared && room.question_minutes != null && (view === "moderate" || view === "audience");
  const canModerate = hasPermission(resolved.workspace, caller, "question:moderate");
  const needsPin = !prepared && !closed && (view === "moderate" || view === "audience");
  // Batch independent reads. Only the optional follow lookup needs both the
  // selected page and the room setting before it can run.
  const [feed, stats, { entitlements, brand }, aggregates, usage, closeReceipt, aiReview, settings, earlier] = await Promise.all([
    // A prepared room has never admitted an audience; the member console needs
    // only its settings. Opened rooms still read their current feed and counts.
    // Audience mode is still a member read, with public visibility applied in
    // SQL before pagination. No visitor identity or participant cookie is read.
    prepared || view === "earlier" ? Promise.resolve({ questions: [], nextCursor: null, rejected: [], rejectedCount: 0, roomRejectedCount: 0, snapshot: null })
      : (canModerate && moderate) || timed ? consoleQuestionPage(room.id, options, view)
      : Promise.all([
        questionsIn(room.id, null, moderate, options, 50, view),
        needsPin ? roomTopPin(room) : null,
      ]).then(([page, upNextId]) => ({ ...page, upNextId, rejected: [], rejectedCount: 0, roomRejectedCount: 0, snapshot: null })),
    prepared ? Promise.resolve(new Map<string, Stats>()) : statsFor([room.id]),
    currentEntitlements().then(async entitlements => ({
      entitlements,
      brand: await memberBrand(workspace, caller, entitlements),
    })),
    // A closed console needs one shared report/survey snapshot. Open/prepared
    // consoles need only management data and retain survey:manage authorization.
    closed
      ? roomReportForRoom(resolved, caller).then(report => ({ report, surveys: canSurvey ? report.surveys : [] }), error => {
        // A scheduled visit can reopen the room between resolution and Report.
        if (error?.code === "PT404") return { report: null, surveys: [] };
        throw error;
      })
      : (canSurvey ? listSurveys(resolved, caller) : Promise.resolve([])).then(surveys => ({ report: null, surveys })),
    room.moderation === "ai"
      ? db().from("ai_moderation_usage").select("count").eq("workspace_id", resolved.workspace.id)
        .eq("day", new Date().toISOString().slice(0, 10)).maybeSingle()
      : Promise.resolve(null),
    // The close-email receipt only an administrator's closed console shows.
    closed && hasPermission(resolved.workspace, caller, "room:manage") && room.closed_at
      ? db().from("close_emails").select("status,recipient_hash").eq("room_id", room.id).eq("closed_at", room.closed_at)
        .order("closed_at", { ascending: false }).limit(1).maybeSingle()
      : Promise.resolve(null),
    canModerate && room.moderation === "ai" && room.ai_review_batch
      ? db().rpc("room_ai_review_progress", { p_room_id: room.id })
      : Promise.resolve(null),
    memberRoomSettings(resolved, caller),
    prepared ? emptyEarlierPage : readEarlier(room.code, view === "earlier", options.cursor, { workspaceId: workspace.id, canModerate }),
  ]);
  if (usage?.error) throw usage.error;
  if (aiReview?.error) throw aiReview.error;

  const answersByEmail = settings?.answersByEmail;
  const showWaiting = canModerate && moderate && answersByEmail && resolved.workspace.kind === "organization";
  const [questions, readyAnswers, reminder, upNextId] = await Promise.all([
    showWaiting ? markEmailWaiting(room.id, view === "earlier" ? earlier.groups.flatMap(group => group.questions) : feed.questions) : feed.questions,
    showWaiting && view === "moderate" && hasPermission(resolved.workspace, caller, "room:manage") && answerTransport()
      ? answerCounts(resolved.workspace.id, room.id) : null,
    closeReceipt?.data && room.closed_at
      ? db().from("answer_sends").select("result").eq("room_id", room.id)
        .eq("kind", "reminder").eq("started_at", room.closed_at).maybeSingle()
      : null,
    // A null pin in the page is authoritative, even without a timer.
    !needsPin ? null
      : "upNextId" in feed && feed.upNextId !== undefined ? feed.upNextId : roomTopPin(room),
  ]);
  return {
    brand,
    closeReceipt: closeReceipt?.data ?? null,
    ...(reminder?.data && reminder.data.result !== "reserved" && {
      reminder: reminder.data.result === "accepted" ? "sent" as const : "unsent" as const,
    }),
    ...(env().ANSWER_FOLLOWS === "on" && answersByEmail !== undefined && { answersByEmail }),
    ...(settings && { nextSession: settings.schedule, discussion: settings.discussion }),
    emailQueueEnabled: !!showWaiting,
    ...(readyAnswers && { readyAnswers }),
    room: toRoom(room, stats.get(room.id), new Date()),
    questions: view === "earlier" ? [] : questions,
    earlier: view === "earlier" && showWaiting ? withEarlierEmailWaiting(earlier, questions) : earlier,
    nextCursor: feed.nextCursor,
    ...aggregates,
    aiRejectedQuestions: feed.rejected,
    aiRejectedCount: feed.rejectedCount,
    roomRejectedCount: feed.roomRejectedCount,
    questionSnapshot: feed.snapshot,
    upNextId,
    ...(timed && settings?.discussion.question_minutes && "timing" in feed ? { timing: feed.timing } : {}),
    aiReviewProgress: (aiReview?.data ?? null) as HostRoomView["aiReviewProgress"],
    aiModerationPaused: room.moderation === "ai" && room.ai_question_allowance !== null
      && (usage?.data?.count ?? 0) >= room.ai_question_allowance,
    workspace: workspaceView(resolved.workspace, caller, entitlements, role),
  };
}

export async function memberRoomSettings(
  { room, workspace }: NonNullable<Awaited<ReturnType<typeof resolveRoom>>>, caller: Caller | null,
) {
  if (workspace.kind !== "organization" || room.code === demoRoomCode()
    || !hasPermission(workspace, caller, "room:read")) return null;
  const { data, error } = await db().from("rooms")
    .select("answers_by_email,vote_limit,question_minutes,starts_at,starts_tz,schedule_repeat,schedule_auto_open,schedule_carry_over,demo:demo_room_resets!demo_room_resets_room_id_fkey(room_id)")
    .eq("workspace_id", workspace.id).eq("id", room.id).maybeSingle();
  if (error) throw error;
  if (!data || data.demo) return null;
  const schedule: SessionSchedule = {
    startsAt: data.starts_at,
    startsTz: data.starts_tz,
    repeat: data.schedule_repeat === "week" || data.schedule_repeat === "2weeks" ? data.schedule_repeat : "none",
    autoOpen: data.schedule_auto_open,
    carryOver: data.schedule_carry_over,
  };
  return { schedule, answersByEmail: data.answers_by_email,
    discussion: { vote_limit: data.vote_limit, question_minutes: data.question_minutes } };
}

function workspaceView(
  workspace: WorkspaceRef,
  caller: Caller,
  entitlements: Entitlements,
  role: Role,
): WorkspaceView {
  return {
    organization: workspace.clerk_org_id ?? "",
    label: "Organization",
    plan: entitlements.planName,
    activeRoomLimit: entitlements.activeRoomLimit,
    participantCap: entitlements.participantCap,
    role,
    canManage: hasPermission(workspace, caller, "room:manage"),
    canTokens: hasPermission(workspace, caller, "token:manage"),
    canBilling: hasPermission(workspace, caller, "billing:manage"),
    invoicesEnabled: env().INVOICE_SERVICE_URL !== "off",
    canModerate: hasPermission(workspace, caller, "question:moderate"),
    canSurvey: hasPermission(workspace, caller, "survey:manage"),
    canBan: hasPermission(workspace, caller, "participant:ban"),
  };
}

/* ── plumbing ───────────────────────────────────────────────────────────── */

type FeedRow = {
  id: string; body: string; status: QuestionStatus; pinned: boolean; vote_count: number;
  moderation_source: "person" | "ai";
  answer_body: string | null; marked_answered_at?: string | null;
  created_at: string; display_name: string | null; mine: boolean | null; voted: boolean;
  participant_id: string | null; cursor: FeedCursor;
};

async function questionsIn(roomId: string, participantId: string | null, moderator: boolean,
  options: FeedOptions, limit = 50, view: MemberFeedView = moderator ? "moderate" : "audience"): Promise<{ questions: Question[]; nextCursor: string | null }> {
  const questionView = view === "moderate" ? "queue" : view === "answered" ? "answered" : "active";
  const { data, error } = await db().rpc("question_feed", {
    // Member views have no anonymous participant to supply. The explicit
    // active selector therefore returns approved rows only.
    p_room_id: roomId, p_participant_id: participantId ?? undefined,
    p_moderator: moderator, p_sort: options.sort,
    p_after: parseCursor(options.cursor) ?? undefined, p_limit: limit, p_view: questionView,
  });
  if (error) throw error;
  return pageFrom((data ?? []) as unknown as FeedRow[], limit, moderator, view, rankBefore(options.cursor));
}
function pageFrom(rows: FeedRow[], limit: number, moderator: boolean, view: MemberFeedView = moderator ? "moderate" : "audience", before = 0) {
  const page = rows.slice(0, limit);
  const ranked = before + page.filter(row => takesRank(row.status)).length;
  return {
    nextCursor: rows.length > limit ? JSON.stringify({ ...page[page.length - 1].cursor, view, ranked }) : null,
    questions: page.map((row): Question => ({
      id: row.id, text: row.body, votes: row.vote_count, status: row.status,
      ...(moderator || (row.mine === true && row.status === "hidden" && row.moderation_source === "ai")
        ? { moderationSource: row.moderation_source === "ai" ? "ai" : "person" }
        : {}),
      answer: row.answer_body, answeredAt: row.marked_answered_at ?? null,
      pinned: row.pinned, byName: row.display_name, mine: row.mine === true,
      voted: row.voted, createdAt: row.created_at,
      participantId: moderator ? row.participant_id : null,
    })),
  };
}

/** Only the authorized Moderate, Answered or Earlier page can carry this bit. Shared feeds derive
 * their contracts from Question, so keep the extension local to the console. */
export type ConsoleQuestion = Question & { emailWaiting?: boolean };

export type EarlierGroup = { sessionId: string; startedAt: string; questionCount: number; answered: number; questions: ConsoleQuestion[] };
export type EarlierPage = { questionCount: number; groups: EarlierGroup[]; nextCursor: string | null };
const emptyEarlierPage: EarlierPage = { questionCount: 0, groups: [], nextCursor: null };

type EarlierRow = Pick<FeedRow, "id" | "body" | "status" | "vote_count" | "created_at" | "display_name" | "answer_body" | "marked_answered_at"> & {
  sessionId: string; sessionStartedAt: string; sessionCount: number; sessionAnswered: number;
};

async function readEarlier(code: string, page: boolean, cursor: string | null,
  member?: { workspaceId: string; canModerate: boolean }, hash?: string | null): Promise<EarlierPage> {
  const { data, error } = await db().rpc("earlier_question_page", {
    p_code: code, p_limit: page ? ROOM_PAGE_SIZE : 0,
    p_workspace_id: member?.workspaceId, p_moderator: member?.canModerate,
    p_token_hash: hash ?? undefined, p_after: page ? parseEarlierCursor(cursor) ?? undefined : undefined,
  });
  if (error) throw error;
  if (!data) return emptyEarlierPage;
  const { count, questions } = data as unknown as { count: number; questions: EarlierRow[] };
  const groups = new Map<string, EarlierGroup>();
  const rows = questions.slice(0, ROOM_PAGE_SIZE);
  for (const q of rows) {
    let group = groups.get(q.sessionId);
    if (!group) {
      group = {
        sessionId: q.sessionId, startedAt: q.sessionStartedAt,
        questionCount: q.sessionCount, answered: q.sessionAnswered, questions: [],
      };
      groups.set(q.sessionId, group);
    }
    group.questions.push({
      id: q.id, text: q.body, status: q.status, votes: q.vote_count, byName: q.display_name,
      createdAt: q.created_at, answer: q.answer_body, answeredAt: q.marked_answered_at ?? null,
      mine: false, voted: false, pinned: false, participantId: null,
    });
  }
  const last = rows.at(-1);
  const nextCursor = questions.length > rows.length && last ? JSON.stringify({
    sessionId: last.sessionId, sessionStartedAt: last.sessionStartedAt, createdAt: last.created_at, id: last.id,
  }) : null;
  return { questionCount: count, groups: [...groups.values()], nextCursor };
}

function withEarlierEmailWaiting(earlier: EarlierPage, questions: ConsoleQuestion[]): EarlierPage {
  const marked = new Map(questions.map(q => [q.id, q]));
  return { ...earlier, groups: earlier.groups.map(group => ({
    ...group, questions: group.questions.map(q => marked.get(q.id) ?? q),
  })) };
}

async function markEmailWaiting(roomId: string, page: Question[]): Promise<ConsoleQuestion[]> {
  // Only a row without a written answer can wait. An Answered page is often all
  // written, and the console refreshes every five seconds (round 44, 2026-12-18).
  const candidates = page.filter(q => !q.answer?.trim()).map(q => q.id);
  if (!candidates.length) return page;
  const { data, error } = await db().from("email_waiting_questions").select("question_id")
    .eq("room_id", roomId).in("question_id", candidates);
  if (error) throw error;
  const waiting = new Set(data.map(row => row.question_id));
  return page.map(q => ({ ...q, emailWaiting: waiting.has(q.id) }));
}

async function consoleQuestionPage(roomId: string, options: FeedOptions, view: MemberFeedView) {
  const limit = 50;
  const { data, error } = await db().rpc("console_question_page", {
    p_room_id: roomId, p_sort: options.sort, p_view: view === "answered" ? "answered" : view === "audience" ? "active" : "queue",
    p_after: parseCursor(options.cursor) ?? undefined,
  });
  if (error) throw error;
  const page = data as unknown as { snapshot: string; questions: FeedRow[]; rejected: FeedRow[]; rejectedCount: number; roomRejectedCount?: number;
    timer: QuestionTimer | null; readAt: number; startedMinutes: number | null; upNextId: string | null; nextQuestionId: string | null };
  const timer = publicTimer(page.timer);
  return {
    ...pageFrom(page.questions, limit, view !== "audience", view, rankBefore(options.cursor)),
    upNextId: page.upNextId,
    timing: { timer: timer && { ...timer, readAt: page.readAt }, startedMinutes: page.startedMinutes, nextQuestionId: page.nextQuestionId },
    snapshot: page.snapshot,
    rejected: pageFrom(page.rejected, limit, true).questions,
    rejectedCount: page.rejectedCount,
    roomRejectedCount: page.roomRejectedCount ?? page.rejectedCount,
  };
}

type SnapshotRoom =
  Omit<PublicRoom, "status" | "openFor" | "closedOn" | "startsAt" | "startsTz" | "branded" | "brand"> & {
    branded?: unknown;
    brand?: { scheme?: unknown; color?: unknown } | null;
    status: string;
    opened_at: string | null;
    closed_at: string | null;
    starts_at: string | null;
    starts_tz: string | null;
    next_auto_open_at?: string | null;
  };
type PublicSnapshot = {
  timer?: QuestionTimer | null;
  readAt: number;
  timerVote?: TimerVote | null;
  room: SnapshotRoom;
  questions: FeedRow[]; visitorName: string | null; banned: boolean; bannedUntil: string | null; nameBlockedUntil: string | null;
  waitingOnModeration: number;
  answeredCount?: number;
  sessionId?: string | null;
  upNextId?: string | null;
  survey: unknown;
  surveys?: unknown;
};
async function publicSnapshot(code: string, hash: string | null, options: FeedOptions, limit: number, view?: PublicFeedView, resetDemo = true) {
  /* The demo room's lazy reset runs beside the read, not before it. It is a
     no-op on all but one render in six hours, and awaiting it first put a whole
     database round trip in front of every render and every five-second poll of
     the shop window (`2026-09-25`). The read is a consistent snapshot either
     way — `public_room_snapshot` is `STABLE`, and PostgreSQL runs every
     statement of a STABLE function on the calling query's snapshot, so it
     cannot see half a reset — and on the one render that races a due reset it
     shows the room as it was; the next poll shows it reset. The RPC checks
     freshness without a room row lock and leaves a busy room to the next poll. */
  const reset = resetDemo ? resetDemoForPage(code) : null;
  const [{ data, error }, resetResult] = await Promise.all([db().rpc("public_room_snapshot", {
    p_code: code, p_token_hash: hash ?? undefined, p_sort: options.sort,
    p_after: parseCursor(options.cursor) ?? undefined, p_limit: limit,
    ...(view ? { p_view: view === "audience" ? "active" : view } : {}),
  }), reset]);
  if (resetResult?.error) throw resetResult.error;
  if (error) throw error;
  if (!data) return null;
  const snapshot = data as unknown as PublicSnapshot;
  return { view: mapVisitorSnapshot(snapshot, hash, options, limit, view), sessionId: snapshot.sessionId ?? null,
    upNextId: snapshot.upNextId ?? null };
}

function resetDemoForPage(code: string) {
  const demo = demoRoomCode();
  return demo && code.toUpperCase() === demo
    ? db().rpc("reset_demo_room", { p_code: code, p_demo_code: demo })
    : null;
}

function mapSnapshotRoom(r: SnapshotRoom, now: Date): PublicRoom {
  const branded = r.branded === true && r.code !== demoRoomCode();
  const status = roomStatus(r.status);
  const prepared = status === "prepared";
  return { code: r.code, name: r.name, status, here: prepared ? 0 : r.here, cap: prepared ? null : r.cap,
    questionCount: prepared ? 0 : r.questionCount, moderated: r.moderated,
    ...(r.voteLimit != null && r.code !== demoRoomCode() && { voteLimit: r.voteLimit }),
    openFor: prepared ? null : status === "closed" ? "-" : r.opened_at === null ? null : elapsedLabel(r.opened_at, now),
    closedOn: !prepared && r.closed_at ? dayLabel(r.closed_at) : null,
    branded, brand: branded ? storedBrandScale(r.brand?.scheme, r.brand?.color) : null,
    startsAt: r.starts_at, startsTz: r.starts_tz, sessionStartedAt: r.opened_at, nextAutoOpenAt: r.next_auto_open_at ?? null,
    logoKey: typeof r.logoKey === "string" && /^[0-9a-f-]{36}$/.test(r.logoKey) ? r.logoKey : null };
}

function mapVisitorSnapshot(value: PublicSnapshot, hash: string | null, options: FeedOptions, limit: number, view?: PublicFeedView, now = new Date()): RoomView {
  const room = mapSnapshotRoom(value.room, now);
  const prepared = room.status === "prepared";
  const blocked = prepared || value.banned;
  const timer = !blocked && room.status === "open" && publicTimer(value.timer);
  const survey = blocked ? null : toPublicSurvey(value.survey);
  const surveys = blocked || !Array.isArray(value.surveys)
    ? []
    : value.surveys.map(toPublicSurvey).filter((item): item is PublicSurvey => item !== null);
  return {
    room,
    // Prepared rooms have never admitted anyone. Keep that public contract here
    // as well as in SQL; opened rooms intentionally retain their visitor state.
    ...(timer ? { timer: { ...timer, readAt: value.readAt } } : {}),
    ...pageFrom(prepared ? [] : value.questions, limit, false, view ?? "audience", rankBefore(options.cursor)),
    answeredCount: prepared ? 0 : value.answeredCount ?? 0,
    visitorName: prepared ? null : value.visitorName,
    hasVisitorCookie: !prepared && hash !== null,
    banned: prepared ? false : value.banned,
    banExpiresAt: prepared || !value.banned ? null : value.bannedUntil,
    nameBlockedUntil: prepared || typeof value.nameBlockedUntil !== "string" ? null : value.nameBlockedUntil,
    waitingOnModeration: prepared ? 0 : value.waitingOnModeration,
    survey,
    surveys,
  };
}

export async function audienceRoomView(
  code: string, options: FeedOptions, view: PublicFeedView, resetDemo = false,
): Promise<AudienceRoomView | null> {
  const hash = await visitorTokenHash();
  return audienceSnapshot(code, options, view, hash, resetDemo);
}

export type RoomFollowMode = "off" | "after-ask" | "check" | "stop";

/** Only the browser page needs this decision. Keep it out of embeds, action
 * receipts and the shared feed. On Live, use the existing top-pin round trip. */
export async function audienceRoomPage(code: string, options: FeedOptions, view: PhoneFeedView) {
  const hash = await visitorTokenHash();
  const enabled = env().ANSWER_FOLLOWS === "on";
  const canonical = code.toUpperCase();
  const demo = canonical === demoRoomCode();
  const skipDetails = demo || (!enabled && !hash);
  const activeView = view === "answered" ? "answered" : "audience";
  const activeOptions = view === "earlier" ? { ...options, cursor: null } : options;
  let [snapshot, details] = await Promise.all([
    audienceSnapshot(code, activeOptions, activeView, hash, true),
    skipDetails ? null : pageDetails(canonical, hash, enabled),
  ]);
  if (!snapshot) return null;
  if (!demo && skipDetails && snapshot.room.startsAt) {
    details = await pageDetails(canonical, hash, enabled);
  }
  const opening = details?.workspace && !details.demo
    ? await openScheduledRoom({ room: details, workspace: details.workspace as WorkspaceRef })
    : null;
  if (opening?.status === "open") {
    snapshot = await audienceSnapshot(code, activeOptions, activeView, hash, false);
    if (!snapshot) return null;
  }
  const { room, banned } = snapshot;
  const plan = opening ?? details;
  const nextOpening = plan && !details?.demo
    && details?.workspace?.kind === "organization" && plan.schedule_auto_open && plan.starts_at
    && (room.status !== "closed" || !plan.purge_after ||
      Date.parse(plan.purge_after) > Date.now())
    ? { startsAt: plan.starts_at }
    : null;
  let follow: RoomFollowMode = "off";
  if (details?.workspace.kind === "organization" && room.status !== "prepared") {
    const visitor = details.visitor[0];
    // PostgREST embeds the composite FK as a list, even though participant_id
    // alone is unique. An empty list means the visitor is not following.
    const following = !!visitor?.answer_follows.length;
    // my_follow_state preserves Stop even after disablement, a ban or deletion
    // of the last question. The visible mine list can also omit hidden asks.
    if (enabled && details.answers_by_email && !details.demo) {
      follow = following || visitor?.ask.length ? "check" : "after-ask";
    } else if (following) follow = "stop";
  }
  const earlier = demo || banned || room.status === "prepared" ? emptyEarlierPage
    : await readEarlier(canonical, view === "earlier", options.cursor, undefined, hash);
  return { feed: snapshot, follow, nextOpening, earlier };
}

async function pageDetails(code: string, hash: string | null, enabled: boolean) {
  const { data, error } = await db().from("rooms").select(`
    id,code,status,purge_after,starts_at,schedule_auto_open,
    answers_by_email,workspace:workspaces!rooms_workspace_id_fkey(${WORKSPACE_COLUMNS}),
    demo:demo_room_resets!demo_room_resets_room_id_fkey(room_id),
    visitor:participants!participants_room_id_fkey(
      answer_follows!answer_follows_participant_id_room_id_fkey(room_id),
      ask:questions!questions_participant_id_fkey(id)
    )
  `).eq("code", code)
    // No signed cookie means no matching participant. Token hashes are 64 hex digits.
    .eq("visitor.token_hash", hash ?? "")
    .limit(enabled ? 1 : 0, { referencedTable: "visitor.ask" }).maybeSingle();
  // A failure in the optional joins must not take asking or ranking down.
  return error ? null : data;
}

async function audienceSnapshot(code: string, options: FeedOptions, view: PublicFeedView, hash: string | null, resetDemo: boolean) {
  const [{ data, error }, reset] = await Promise.all([db().rpc("participant_room_feed", {
    p_code: code, p_token_hash: hash ?? undefined, p_sort: options.sort,
    p_after: parseCursor(options.cursor) ?? undefined, p_view: view === "audience" ? "active" : view,
  }), resetDemo ? resetDemoForPage(code) : null]);
  if (reset?.error) throw reset.error;
  if (error) throw error;
  if (!data) return null;
  const value = data as unknown as PublicSnapshot & Pick<AudienceRoomView, "readAt" | "mine" | "voted" | "openVoteCount" | "choices" | "clouds">;
  const { readAt, mine, voted, openVoteCount, choices, clouds } = value;
  const snapshot = mapVisitorSnapshot(value, hash, options, ROOM_PAGE_SIZE, view, new Date(readAt));
  const ownWaiting = snapshot.banned || snapshot.room.status === "prepared" ? [] : value.questions
    .filter(row => row.mine && (row.status === "pending" || (row.status === "hidden" && row.moderation_source === "ai")))
    .map(row => ({ question: pageFrom([row], 1, false).questions[0], cursor: row.cursor }));
  return { ...snapshot, readAt, mine, voted, openVoteCount, choices, clouds, ownWaiting,
    ...(value.timerVote && snapshot.timer?.roundId === value.timerVote.roundId && {
      timerVote: { roundId: value.timerVote.roundId, keepGoing: value.timerVote.keepGoing },
    }),
    upNextId: view === "answered" || snapshot.banned || snapshot.room.status !== "open" ? null : value.upNextId ?? null };
}

/** Match the approved pinned Top cursor (votes, oldest ask, ID). The private
 * page may start with a waiting row, be sorted by Recent, or be past page one. */
async function roomTopPin(room: RoomRow): Promise<string | null> {
  if (!room.current_session_id) return null;
  const { data, error } = await db().from("questions").select("id")
    .eq("room_id", room.id).eq("session_id", room.current_session_id)
    .eq("status", "approved").eq("pinned", true)
    .order("vote_count", { ascending: false }).order("created_at").order("id").limit(1).maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
}

export async function participantWaitingState(code: string): Promise<ParticipantWaitingState | null> {
  const hash = await visitorTokenHash();
  if (!hash) return null;
  const { data, error } = await db().rpc("participant_waiting_state", { p_code: code, p_token_hash: hash });
  if (error) throw error;
  return data as unknown as ParticipantWaitingState | null;
}

const sharedKeys = ["active:top", "active:recent", "answered:top", "answered:recent"] as const;
export function mapSharedRoomFeed(value: unknown): FeedRead {
  const source = value as { readAt: number; timer?: QuestionTimer; room: SnapshotRoom; answeredCount: number; feeds: Partial<Record<FeedKey, FeedRow[]>>; surveys: unknown[] };
  const room = mapSnapshotRoom(source.room, new Date(source.readAt));
  const feeds: FeedRead["feed"]["feeds"] = {};
  if (room.status !== "prepared") for (const key of sharedKeys) {
    feeds[key] = (source.feeds[key] ?? []).flatMap((row): SharedFeedRow[] => {
      if (row.status !== (key.startsWith("active:") ? "approved" : "answered")) return [];
      const { id, bucket, pin, score, time } = row.cursor;
      return [{ question: {
        id: row.id, text: row.body, status: row.status, votes: row.vote_count,
        answer: row.answer_body, answeredAt: row.marked_answered_at ?? null, pinned: row.pinned,
        byName: row.display_name, createdAt: row.created_at,
      }, cursor: { id, bucket, pin, score, time } }];
    });
  }
  const surveys = room.status === "prepared" ? [] : source.surveys.map(toSharedSurvey).filter(survey => survey !== null);
  const timer = room.status === "open" && publicTimer(source.timer);
  return { readAt: source.readAt, feed: { room, feeds, surveys, ...(timer ? { timer } : {}),
    answeredCount: room.status === "prepared" ? 0 : source.answeredCount } };
}

export async function sharedRoomFeed(code: string, resetDemo = false): Promise<FeedRead | null> {
  const [{ data, error }, reset] = await Promise.all([
    db().rpc("shared_room_feed", { p_code: code }), resetDemo ? resetDemoForPage(code) : null,
  ]);
  if (reset?.error) throw reset.error;
  if (error) throw error;
  return data ? mapSharedRoomFeed(data) : null;
}

/** The wall's initial page can open a due room. Its shared HTTP feed still
 * only reads, including when a wall remains mounted between sessions. */
export async function publicWallPage(code: string) {
  const view = await sharedRoomFeed(code, true);
  const startsAt = view?.feed.room.startsAt;
  if (!startsAt || Date.parse(startsAt) > Date.now() || view?.feed.room.code === demoRoomCode()) return view;
  const resolved = await resolveRoom(code);
  if (!resolved || !await openScheduledRoom(resolved)) return view;
  return sharedRoomFeed(code);
}

/** Explicit allowlist: host notes and internal IDs never enter public props. */
export function publicRoom(room: Room): PublicRoom {
  const status = roomStatus(room.status);
  const prepared = status === "prepared";
  return {
    code: room.code, name: room.name, status, here: prepared ? 0 : room.here,
    cap: prepared ? null : room.cap, questionCount: prepared ? 0 : room.questionCount, moderated: room.moderated,
    openFor: prepared ? null : room.openFor, closedOn: prepared ? null : room.closedOn,
    startsAt: room.startsAt, startsTz: room.startsTz, branded: false, brand: null,
  };
}

async function statsFor(roomIds: string[]): Promise<Map<string, Stats>> {
  if (roomIds.length === 0) return new Map();
  const { data, error } = await db()
    .from("room_stats")
    .select("room_id, here_now, session_joined_total, session_question_count, session_waiting_count, session_answered_count")
    .in("room_id", roomIds);
  if (error) throw error;

  const map = new Map<string, Stats>();
  for (const row of data ?? []) {
    if (row.room_id) map.set(row.room_id, row);
  }
  return map;
}

function toRoom(row: RoomRow, stats: Stats | undefined, now: Date): Room {
  const status = roomStatus(row.status);
  const prepared = status === "prepared";
  const closed = status === "closed";
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    status,
    here: stats?.here_now ?? 0,
    // The creation stamp is a fallback. Opening can still change this cap.
    cap: prepared ? null : row.participant_cap,
    questionCount: stats?.session_question_count ?? 0,
    waiting: stats?.session_waiting_count ?? 0,
    answered: stats?.session_answered_count ?? 0,
    moderation: moderationMode(row.moderation),
    moderated: row.moderated,
    openFor: prepared ? null : closed ? "—" : row.opened_at === null ? null : elapsedLabel(row.opened_at, now),
    createdAt: row.created_at,
    openedAt: row.opened_at,
    nextAutoOpenAt: row.schedule_auto_open ? row.starts_at : null,
    startsAt: row.starts_at,
    startsTz: row.starts_tz,
    closedOn: row.closed_at ? dayLabel(row.closed_at) : null,
    closedAt: row.closed_at,
    purgeNote: closed && row.code !== demoRoomCode() ? purgeLabel(row.purge_after, now) : null,
    joinedTotal: stats?.session_joined_total ?? 0,
    currentSessionId: row.current_session_id,
    sessionTimeZone: timeZoneForRoom(row),
  };
}

function moderationMode(value: unknown): ModerationMode {
  if (value === "none" || value === "manual" || value === "ai") return value;
  throw new Error("invalid_moderation_mode");
}

function roomStatus(status: unknown): RoomStatus {
  if (status === "prepared" || status === "open" || status === "closed") return status;
  throw new Error("invalid_room_status");
}
