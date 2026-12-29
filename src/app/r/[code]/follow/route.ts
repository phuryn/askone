import { followHeaders, followOptions, followRoom, followWrite, issueFollow, slowDown, unavailable } from "@/lib/follow";
import { rateLimit } from "@/lib/rate-limit";
import { CookiesRequired, ParticipantBanned, requireVisitor, RoomFull, RoomNotOpen, visitorTokenHash } from "@/lib/visitor";
import { participantAdmissionRefusal } from "@/lib/participant-questions";
import { db } from "@/lib/db";

export async function POST(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const body = await followWrite(request);
  if (body instanceof Response) return body;
  if (!followOptions().p_enabled) return unavailable();
  const target = await followRoom((await params).code);
  if (!target || target.room.status !== "open") return unavailable();
  const token = await visitorTokenHash();
  if (!token) return new Response("Turn cookies on and return to the room to follow your questions.", {
    status: 400, headers: followHeaders,
  });
  // An unrelated visitor's cookie must not claim a new seat through this form.
  const { data, error } = await db().rpc("my_follow_state", {
    p_room_id: target.room.id, p_token_hash: token, ...followOptions(),
  });
  if (error) throw error;
  if (data !== "available") return unavailable();
  try {
    const visitor = await requireVisitor(target.room.id);
    const limited = await rateLimit(target.workspace.id, visitor.tokenHash, "follow", 12);
    if (limited) return slowDown(limited.retryAfter);
    return issueFollow(target.room.id, visitor.tokenHash);
  } catch (error) {
    if (error instanceof RoomFull) {
      return new Response(participantAdmissionRefusal(error).error, { status: 400, headers: followHeaders });
    }
    if (error instanceof CookiesRequired || error instanceof ParticipantBanned || error instanceof RoomNotOpen) return unavailable();
    throw error;
  }
}
