import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { db } from "./db";
import { demoRoomCode } from "./demo-config";
import { env } from "./env";
import { assertSameOrigin } from "./request";
import { resolveRoom } from "./rooms";
import { handOffLinkCode } from "./zoom-link-cookie";

export const followHeaders = {
  "Cache-Control": "private, no-store", "Netlify-CDN-Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
};
export const followCookie = { name: "askone_follow", path: "/follow", to: "/follow", maxAge: 600 };

// Binds Confirm to the account the review page showed. Another account signed
// in since then (someone else on a shared browser) must review again, so a
// follow never reaches a person who did not see and confirm it.
export function followReviewer(ticketHash: string, userId: string) {
  return createHmac("sha256", env().PARTICIPANT_COOKIE_SECRET).update(`askone/follow-review/v1\0${ticketHash}\0${userId}`).digest("base64url");
}

export function sameFollowReviewer(sent: string | null, ticketHash: string, userId: string) {
  if (!sent) return false;
  const expected = Buffer.from(followReviewer(ticketHash, userId));
  const actual = Buffer.from(sent);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function unavailable() {
  return new Response("Following is unavailable. Return to the room and try again.", { status: 404, headers: followHeaders });
}

export function slowDown(seconds: number) {
  return new Response(`Please wait ${seconds} seconds and try again.`, {
    status: 429, headers: { ...followHeaders, "Retry-After": String(seconds) },
  });
}

// The two room forms have no fields. Confirmation sends only the six-byte
// room code displayed at review, never a proof, visitor or account identifier.
export async function followWrite(request: Request, confirmation = false) {
  try { await assertSameOrigin(); }
  catch { return new Response(null, { status: 403, headers: followHeaders }); }
  const reader = request.body?.getReader();
  let body = "";
  if (reader) {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (body.length + chunk.value.byteLength > (confirmation ? 6 : 0)) {
        await reader.cancel();
        return new Response(null, { status: 413, headers: followHeaders });
      }
      body += String.fromCharCode(...chunk.value);
    }
  }
  return !confirmation || /^[A-Z0-9]{6}$/.test(body) ? body : unavailable();
}

export function followOptions() {
  return { p_enabled: env().ANSWER_FOLLOWS === "on", p_demo_code: demoRoomCode() };
}

export async function followRoom(code: string) {
  if (!/^[a-zA-Z0-9]{6}$/.test(code)) return null;
  const target = await resolveRoom(code);
  if (!target || target.workspace.kind !== "organization" || target.room.status === "prepared"
    || target.room.code === demoRoomCode()) return null;
  return target;
}

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export async function issueFollow(roomId: string, tokenHash: string) {
  const ticket = randomBytes(32).toString("base64url");
  const { error } = await db().rpc("issue_follow_ticket", {
    p_room_id: roomId, p_token_hash: tokenHash, p_ticket_hash: digest(ticket), ...followOptions(),
  });
  if (error?.code === "PT404") return unavailable();
  if (error) throw error;
  const response = handOffLinkCode(ticket, followCookie);
  response.headers.set("Netlify-CDN-Cache-Control", "no-store");
  return response;
}

const roomSchema = z.object({ code: z.string().regex(/^[A-Z0-9]{6}$/), name: z.string(), branded: z.boolean() });
export type FollowRoom = z.infer<typeof roomSchema>;

export async function reviewFollow() {
  const ticket = (await cookies()).get(followCookie.name)?.value;
  if (!ticket || !/^[\w-]{43}$/.test(ticket) || !followOptions().p_enabled) return null;
  const hash = digest(ticket);
  const { data, error } = await db().rpc("review_follow_ticket", { p_ticket_hash: hash, ...followOptions() });
  if (error?.code === "PT404") return null;
  if (error) throw error;
  return { hash, room: roomSchema.parse(data) };
}

export async function spendFollow(hash: string, code: string, userId: string) {
  const { data, error } = await db().rpc("confirm_follow", {
    p_ticket_hash: hash, p_room_code: code, p_clerk_user_id: userId, ...followOptions(),
  });
  if (error?.code === "PT404") return null;
  if (error) throw error;
  return roomSchema.parse(data);
}
