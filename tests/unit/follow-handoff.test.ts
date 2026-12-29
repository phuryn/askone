import { renderToStaticMarkup } from "react-dom/server";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as start } from "@/app/r/[code]/follow/route";
import { GET as state, POST as stop } from "@/app/r/[code]/following/route";
import { confirmFollowing } from "@/app/follow/actions";
import FollowPage from "@/app/follow/page";
import { followReviewer } from "@/lib/follow";
import { RoomFull } from "@/lib/visitor";
import { isFollowReturn, privateFollowSurface } from "@/lib/embed-policy";

const m = vi.hoisted(() => ({
  auth: vi.fn(), user: vi.fn(), rpc: vi.fn(), origin: vi.fn(), room: vi.fn(), token: vi.fn(),
  current: vi.fn(), require: vi.fn(), limit: vi.fn(), cookie: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({ auth: m.auth, clerkClient: () => ({ users: { getUser: m.user } }) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(url); } }));
vi.mock("next/headers", () => ({ cookies: () => ({ get: m.cookie }) }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: m.rpc }) }));
vi.mock("@/lib/env", () => ({ env: () => process.env }));
vi.mock("@/lib/request", () => ({ assertSameOrigin: m.origin, requestOrigin: () => "https://example.test" }));
vi.mock("@/lib/rooms", () => ({ resolveRoom: m.room }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: m.limit }));
vi.mock("@/lib/visitor", () => ({ visitorTokenHash: m.token, currentVisitor: m.current, requireVisitor: m.require,
  CookiesRequired: class {}, ParticipantBanned: class {}, RoomNotOpen: class {}, RoomFull: class {} }));

const room = { code: "ABC123", name: "All hands", branded: false };
const target = { room: { ...room, id: "room", status: "open" }, workspace: { id: "org", kind: "organization" } };
const context = { params: Promise.resolve({ code: room.code }) };
const post = (body?: string) => new Request("https://example.test/", { method: "POST", body });
const proof = "x".repeat(43);
const digest = (ticket: string) => createHash("sha256").update(ticket).digest("hex");
// Confirm as the review page for `reviewedAs` would send it.
const confirm = (code: string, reviewedAs = "first") => new Request("https://example.test/", {
  method: "POST", body: code, headers: { "X-Follow-Review": followReviewer(digest(proof), reviewedAs) },
});
function account(userId: string, status = "verified") {
  m.auth.mockResolvedValue({ userId });
  m.user.mockResolvedValue({ primaryEmailAddressId: "main", emailAddresses: [
    { id: "other", emailAddress: "other@example.test", verification: { status: "verified" } },
    { id: "main", emailAddress: userId + "@example.test", verification: { status } },
  ] });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("ANSWER_FOLLOWS", "on");
  vi.stubEnv("DEMO_ROOM_CODE", "");
  vi.stubEnv("PARTICIPANT_COOKIE_SECRET", "test-secret".repeat(4));
  m.cookie.mockReturnValue({ value: proof });
  m.token.mockResolvedValue("visitor");
  m.current.mockResolvedValue({ tokenHash: "visitor" });
  m.require.mockResolvedValue({ tokenHash: "visitor" });
  m.room.mockResolvedValue(target);
  m.rpc.mockResolvedValue({ data: { ...room, participant_id: "private" } });
  account("first");
});
afterEach(() => vi.unstubAllEnvs());

it("spends nothing for a cookie that was never admitted", async () => {
  m.rpc.mockResolvedValueOnce({ data: "hidden" });
  expect((await start(post(), context)).status).toBe(404);
  expect(m.limit).not.toHaveBeenCalled();
  expect(m.require).not.toHaveBeenCalled();
});

it("shows the room's full message to a returning asker without issuing a follow ticket", async () => {
  m.rpc.mockResolvedValueOnce({ data: "available" });
  m.require.mockRejectedValueOnce(new RoomFull());
  const result = await start(post(), context);
  expect(result.status).toBe(400);
  expect(await result.text()).toBe("This room is full — it has reached the number of people the plan allows.");
  expect(result.headers.get("cache-control")).toBe("private, no-store");
  expect(result.headers.has("set-cookie")).toBe(false);
  expect(m.rpc).toHaveBeenCalledTimes(1);
  expect(m.limit).not.toHaveBeenCalled();
});

it("limits the verified reviewer before looking up an email", async () => {
  m.limit.mockResolvedValue({ retryAfter: 18, error: "Please wait 18 seconds before trying again." });
  const result = await FollowPage();
  expect(m.limit).toHaveBeenCalledWith("org", "first", "follow-review", 30);
  expect(m.user).not.toHaveBeenCalled();
  expect(renderToStaticMarkup(result)).toContain("18 seconds");
});

it("hands off only a digest to SQL and a short HTTPS path cookie to the browser", async () => {
  m.rpc.mockResolvedValueOnce({ data: "available" });
  const result = await start(post(), context);
  expect(result.status).toBe(303);
  expect(result.headers.get("location")).toBe("https://example.test/follow");
  const cookie = result.headers.get("set-cookie")!;
  const ticket = cookie.match(/askone_follow=([\w-]{43});/)![1];
  for (const flag of ["HttpOnly", "Secure", "SameSite=lax", "Max-Age=600", "Path=/follow"]) expect(cookie).toContain(flag);
  expect(m.rpc).toHaveBeenCalledWith("issue_follow_ticket", expect.objectContaining({
    p_ticket_hash: digest(ticket), p_token_hash: "visitor", p_room_id: "room",
  }));
  expect(m.auth).not.toHaveBeenCalled();
});

it("refuses foreign writes, unexpected fields and missing cookies before admission", async () => {
  m.origin.mockRejectedValueOnce(new Error());
  expect((await start(post(), context)).status).toBe(403);
  expect((await stop(post("user"), context)).status).toBe(413);
  expect((await confirmFollowing(post("ABC123X"))).status).toBe(413);
  m.token.mockResolvedValue(null);
  expect((await start(post(), context)).status).toBe(400);
  m.current.mockResolvedValue(null);
  expect((await stop(post(), context)).status).toBe(404);
  expect(m.rpc).not.toHaveBeenCalled();
  expect(m.require).not.toHaveBeenCalled();
});

it("does not admit a non-asker or a configured demo, prepared or provider room", async () => {
  m.rpc.mockResolvedValue({ data: "hidden" });
  expect((await start(post(), context)).status).toBe(404);
  m.room.mockResolvedValueOnce({ ...target, room: { ...target.room, status: "prepared" } });
  expect((await start(post(), context)).status).toBe(404);
  m.room.mockResolvedValueOnce({ ...target, workspace: { kind: "zoom" } });
  expect((await start(post(), context)).status).toBe(404);
  vi.stubEnv("DEMO_ROOM_CODE", room.code);
  expect((await start(post(), context)).status).toBe(404);
  expect(m.rpc).toHaveBeenCalledTimes(1);
  expect(m.require).not.toHaveBeenCalled();
});

it("keeps state and Stop private and available with both the switch off and the room closed", async () => {
  vi.stubEnv("ANSWER_FOLLOWS", "off");
  m.room.mockResolvedValue({ ...target, room: { ...target.room, status: "closed" } });
  expect((await start(post(), context)).status).toBe(404);
  expect((await confirmFollowing(post(room.code))).status).toBe(404);
  m.rpc.mockResolvedValue({ data: "following" });
  const response = await state(new Request("https://example.test"), context);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ state: "following" });
  expect((await stop(post(), context)).status).toBe(204);
  expect(m.rpc).toHaveBeenCalledWith("stop_follow", { p_room_id: "room", p_token_hash: "visitor" });
  expect(m.auth).not.toHaveBeenCalled();
  expect(m.require).not.toHaveBeenCalled();
});

it("treats pending sessions as signed out on review and confirmation", async () => {
  m.auth.mockImplementation(({ treatPendingAsSignedOut }) => ({ userId: treatPendingAsSignedOut ? null : "pending" }));
  await expect(FollowPage()).rejects.toThrow("/sign-up?redirect_url=%2Ffollow");
  expect((await confirmFollowing(post(room.code))).status).toBe(401);
  expect(m.user).not.toHaveBeenCalled();
});

it("reviews without spending and confirms only as the reviewed account with its verified primary", async () => {
  expect((await FollowPage()).props).toEqual({ room, email: "first@example.test", reviewer: followReviewer(digest(proof), "first") });
  expect(m.rpc).toHaveBeenCalledTimes(1);
  account("first", "unverified");
  expect((await confirmFollowing(confirm(room.code))).status).toBe(422);
  // Someone else signed in on this browser after the review: refused, ticket unspent.
  account("second");
  expect((await confirmFollowing(confirm(room.code))).status).toBe(409);
  expect((await confirmFollowing(post(room.code))).status).toBe(409);
  const forged = new Request("https://example.test/", { method: "POST", body: room.code, headers: { "X-Follow-Review": "x" } });
  expect((await confirmFollowing(forged)).status).toBe(409);
  expect(m.rpc.mock.calls.some(([name]) => name === "confirm_follow")).toBe(false);
  // The second account reviews again and confirms as itself.
  const result = await confirmFollowing(confirm(room.code, "second"));
  expect(await result.json()).toEqual({ room, email: "second@example.test" });
  expect(result.headers.get("cache-control")).toContain("no-store");
  expect(result.headers.get("set-cookie")).toContain("Max-Age=0");
  expect(m.rpc.mock.calls.filter(([name]) => name === "confirm_follow")).toEqual([["confirm_follow", {
    p_ticket_hash: digest(proof), p_clerk_user_id: "second", p_room_code: room.code, p_enabled: true, p_demo_code: undefined,
  }]]);
});

it("a changed room, consumed ticket or blocked cookie cannot bind an account", async () => {
  expect((await confirmFollowing(post("DEF456"))).status).toBe(404);
  m.rpc.mockResolvedValueOnce({ error: { code: "PT404" } });
  expect((await confirmFollowing(confirm(room.code))).status).toBe(404);
  m.cookie.mockReturnValue(undefined);
  expect((await confirmFollowing(post(room.code))).status).toBe(404);
  expect(m.auth).not.toHaveBeenCalled();
});

it("keeps Clarity off review and confirmation, including Clerk's normalized return on form switches", () => {
  vi.stubEnv("APP_URL", "https://example.test");
  vi.stubEnv("DEPLOY_PRIME_URL", "");
  for (const path of ["/follow", "/follow/confirm"]) expect(privateFollowSurface(path, null)).toBe(true);
  // The room keeps its masked recorder, Following card and Stop included.
  for (const path of ["/r/ABC123", "/r/%41BC123"]) expect(privateFollowSurface(path, null)).toBe(false);
  for (const redirect of ["/follow", "https://example.test/follow"]) {
    expect(privateFollowSurface("/sign-in", redirect)).toBe(true);
    expect(privateFollowSurface("/sign-up", redirect)).toBe(true);
  }
  for (const redirect of ["//example.test/follow", "https://other.test/follow", "/follow?x", "/keep"]) {
    expect(isFollowReturn(redirect)).toBe(false);
  }
  expect(privateFollowSurface("/r/ABC123/projector", null)).toBe(false);
});
