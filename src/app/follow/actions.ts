import "server-only";
import { NextResponse } from "next/server";
import { followCookie, followHeaders, followRoom, followWrite, reviewFollow, sameFollowReviewer, slowDown, spendFollow,
  unavailable } from "@/lib/follow";
import { verifiedEmail } from "@/lib/organization-service";
import { rateLimit } from "@/lib/rate-limit";
import { currentCaller } from "@/lib/session";

// A route response can clear the path cookie without Next re-rendering the
// review around a spent ticket. The success receipt stays in this tab only.
export async function confirmFollowing(request: Request) {
  const code = await followWrite(request, true);
  if (code instanceof Response) return code;
  const proof = await reviewFollow();
  if (!proof || proof.room.code !== code) return unavailable();
  const caller = await currentCaller();
  if (!caller) return new Response(null, { status: 401, headers: followHeaders });
  const target = await followRoom(code);
  if (!target) return unavailable();
  const limited = await rateLimit(target.workspace.id, caller.userId, "follow-confirm", 12);
  if (limited) return slowDown(limited.retryAfter);
  const email = await verifiedEmail(caller.userId);
  if (!email) return new Response(null, { status: 422, headers: followHeaders });
  // The review page showed another account: refuse before the ticket is spent.
  if (!sameFollowReviewer(request.headers.get("x-follow-review"), proof.hash, caller.userId)) {
    return new Response(null, { status: 409, headers: followHeaders });
  }
  const room = await spendFollow(proof.hash, code, caller.userId);
  if (!room) return unavailable();
  const response = NextResponse.json({ room, email }, { headers: followHeaders });
  response.cookies.set(followCookie.name, "", { path: followCookie.path, httpOnly: true, sameSite: "lax", maxAge: 0 });
  return response;
}
