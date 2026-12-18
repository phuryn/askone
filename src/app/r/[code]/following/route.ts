import { db } from "@/lib/db";
import { followHeaders, followOptions, followRoom, followWrite, slowDown, unavailable } from "@/lib/follow";
import { rateLimit } from "@/lib/rate-limit";
import { currentVisitor, visitorTokenHash } from "@/lib/visitor";

type Context = { params: Promise<{ code: string }> };

export async function GET(_request: Request, { params }: Context) {
  const token = await visitorTokenHash();
  const target = token && await followRoom((await params).code);
  if (!target) return unavailable();
  const { data, error } = await db().rpc("my_follow_state", {
    p_room_id: target.room.id, p_token_hash: token, ...followOptions(),
  });
  if (error) throw error;
  return Response.json({ state: data }, { headers: followHeaders });
}

export async function POST(request: Request, { params }: Context) {
  const body = await followWrite(request);
  if (body instanceof Response) return body;
  const target = await followRoom((await params).code);
  if (!target) return unavailable();
  const visitor = await currentVisitor(target.room.id);
  if (!visitor) return unavailable();
  const limited = await rateLimit(target.workspace.id, visitor.tokenHash, "follow-stop", 30);
  if (limited) return slowDown(limited.retryAfter);
  const { error } = await db().rpc("stop_follow", { p_room_id: target.room.id, p_token_hash: visitor.tokenHash });
  if (error?.code === "PT404") return unavailable();
  if (error) throw error;
  return new Response(null, { status: 204, headers: followHeaders });
}
