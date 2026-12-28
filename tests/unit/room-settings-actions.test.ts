import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Real actions, validation and permissions. Database, Origin, session, rate
// limiter, cache and mail adapters are mocked; integration proves SQL effects.
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), resolve: vi.fn(), current: vi.fn(),
  limit: vi.fn(), origin: vi.fn(), revalidate: vi.fn(), visitor: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ env: () => ({ ANSWER_FOLLOWS: process.env.ANSWER_FOLLOWS }) }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not-found"); }, redirect: () => { throw new Error("redirect"); } }));
vi.mock("@/lib/request", () => ({ assertSameOrigin: mocks.origin }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/rooms", () => ({ resolveRoom: mocks.resolve, resolveRoomById: mocks.resolve, currentWorkspace: mocks.current }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.limit }));
vi.mock("@/lib/close-email", () => ({ deliverCloseEmail: vi.fn(), recipientHash: () => "hash" }));
vi.mock("@/lib/visitor", () => ({ requireVisitor: mocks.visitor, prepareVisitor: vi.fn(),
  CookiesRequired: class extends Error {}, ParticipantBanned: class extends Error {},
  RoomFull: class extends Error {}, RoomNotOpen: class extends Error {} }));

import { changeQuestionTimer, previewRoomModeration, updateRoomAnswersByEmail, updateRoomDiscussionSetting, updateRoomModeration, updateRoomName } from "@/app/actions";
import { moderationConfirmation, roomModerationInput } from "@/lib/validation";

const workspace = { id: "workspace-a", kind: "organization", clerk_org_id: "org-a" };
const caller = { userId: "user-a", orgId: "org-a", orgRole: "org:admin" };
const room = { id: "room-a", code: "ABC123", status: "open", moderated: true };
const snapshot = { moderated: true, pendingCount: 4, pendingToken: "a".repeat(32), aiCount: 2, aiToken: "c".repeat(32) };
const input = { moderation: "none" as const, pendingToken: snapshot.pendingToken };
const operations = [
  ["vote limit", () => updateRoomDiscussionSetting(room.code, { organization: "org-a", setting: "vote_limit", value: "3" })],
  ["question time", () => updateRoomDiscussionSetting(room.code, { organization: "org-a", setting: "question_minutes", value: "8" })],
  ["answers by email", () => updateRoomAnswersByEmail("ABC123", true)],
  ["rename", () => updateRoomName("ABC123", "Renamed")],
  ["preview", () => previewRoomModeration("ABC123")],
  ["moderation", () => updateRoomModeration("ABC123", input)],
] as const;

afterEach(() => { vi.unstubAllEnvs(); });
beforeEach(() => {
  vi.stubEnv("ANSWER_FOLLOWS", "on");
  vi.stubEnv("DEMO_ROOM_CODE", "DEM123");
  vi.clearAllMocks();
  mocks.resolve.mockResolvedValue({ workspace, room });
  mocks.current.mockResolvedValue({ workspace, caller });
  mocks.limit.mockResolvedValue(null);
  mocks.origin.mockResolvedValue(undefined);
  mocks.rpc.mockResolvedValue({ data: { applied: true }, error: null });
});

describe("room settings authorization", () => {
  it.each(["start", "addMinute", "stop", "markAnswered", "keepGoing", "moveOn"] as const)(
    "rechecks the rendered organization and moderator for timer %s", async action => {
      const questionId = crypto.randomUUID(), sessionId = crypto.randomUUID(), roundId = crypto.randomUUID();
      const run = (organization = "org-a") => changeQuestionTimer(room.code, {
        organization, sessionId, questionId, command: action === "start" ? { action, minutes: 5 } : { action, roundId },
      });
      expect(await run("org-b")).toHaveProperty("error", expect.stringContaining("organization changed"));
      expect(mocks.resolve).not.toHaveBeenCalled();
      mocks.current.mockResolvedValueOnce(null);
      await expect(run()).rejects.toThrow("not-found");
      mocks.resolve.mockResolvedValueOnce({ workspace: { ...workspace, clerk_org_id: "org-b" }, room });
      await expect(run()).rejects.toThrow("not-found");
      expect(mocks.rpc).not.toHaveBeenCalled();
      mocks.current.mockResolvedValue({ workspace, caller: { ...caller, orgRole: "org:moderator" } });
      mocks.rpc.mockResolvedValueOnce({ data: { token: crypto.randomUUID(), transaction: "42" }, error: null });
      await run();
      expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("change_question_timer", {
        p_workspace_id: workspace.id, p_room_id: room.id, p_session_id: sessionId, p_question_id: questionId,
        p_action: action, ...(action === "start" ? { p_minutes: 5 } : { p_round_id: roundId }),
      });
      expect(mocks.current).toHaveBeenCalledTimes(4);
    });
  it.each(["vote_limit", "question_minutes"] as const)("binds %s to the rendered organization and validates the option", async setting => {
    const change = (value: string, organization = "org-a") => updateRoomDiscussionSetting(room.code, { organization, setting, value });
    expect(await change("3", "org-b")).toHaveProperty("error", expect.stringContaining("organization changed"));
    expect(mocks.resolve).not.toHaveBeenCalled();
    expect(await change("03")).toHaveProperty("error");
    expect(await change(setting === "vote_limit" ? "8" : "2")).toHaveProperty("error");
    expect(mocks.rpc).not.toHaveBeenCalled();
    for (const value of ["3", ""]) {
      expect(await change(value)).toEqual({ ok: true });
      expect(mocks.rpc).toHaveBeenLastCalledWith("set_room_discussion_setting", {
        p_workspace_id: workspace.id, p_room_id: room.id, p_demo_code: "DEM123",
        p_setting: setting, p_value: value === "" ? null : 3,
      });
    }
    mocks.resolve.mockResolvedValue({ workspace, room: { ...room, code: "DEM123" } });
    await expect(change("3")).rejects.toThrow("not-found");
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });
  it.each(operations)("%s refuses foreign, missing, signed-out and moderator callers alike", async (_name, run) => {
    for (const actor of [{ ...caller, orgId: "org-b" }, { ...caller, orgRole: "org:moderator" }, null]) {
      mocks.current.mockResolvedValue(actor ? { workspace, caller: actor } : null);
      await expect(run()).rejects.toThrow("not-found");
    }
    mocks.resolve.mockResolvedValue(null);
    await expect(run()).rejects.toThrow("not-found");
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.visitor).not.toHaveBeenCalled();
  });
  it.each(operations)("%s checks Origin before the read and uses the shared room rate bucket", async (_name, run) => {
    mocks.origin.mockRejectedValueOnce(new Error("bad-origin"));
    await expect(run()).rejects.toThrow("bad-origin");
    expect(mocks.resolve).not.toHaveBeenCalled();
    mocks.limit.mockResolvedValue({ error: "Wait", retryAfter: 12 });
    expect(await run()).toEqual({ error: "Wait", retryAfter: 12 });
    expect(mocks.limit).toHaveBeenCalledWith(workspace.id, caller.userId, "room", 30);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("room settings contracts", () => {
  it("binds the write to the resolved owner and room and excludes the configured demo", async () => {
    for (const choice of [true, false]) {
      expect(await updateRoomAnswersByEmail(room.code, choice)).toEqual({ ok: true });
      expect(mocks.rpc).toHaveBeenLastCalledWith("set_room_answers_by_email", {
        p_workspace_id: workspace.id, p_room_id: room.id, p_answers_by_email: choice, p_demo_code: "DEM123",
      });
    }
    mocks.rpc.mockClear();
    expect(await updateRoomAnswersByEmail(room.code, "false" as unknown as boolean)).toHaveProperty("error");
    vi.stubEnv("DEMO_ROOM_CODE", room.code);
    await expect(updateRoomAnswersByEmail(room.code, true)).rejects.toThrow("not-found");
    vi.stubEnv("DEMO_ROOM_CODE", "");
    vi.stubEnv("ANSWER_FOLLOWS", "off");
    await expect(updateRoomAnswersByEmail(room.code, true)).rejects.toThrow("not-found");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each(["prepared", "open", "closed"])("renames a %s room with no lifecycle or moderation write", async status => {
    mocks.resolve.mockResolvedValue({ workspace, room: { ...room, status } });
    expect(await updateRoomName("abc123", " <script>plain text</script> ")).toEqual({ ok: true });
    expect(mocks.rpc).toHaveBeenCalledWith("update_room_name", { p_room_id: room.id, p_name: "<script>plain text</script>" });
    expect(mocks.revalidate.mock.calls.map(([path]) => path)).toEqual(["/rooms", "/rooms/ABC123", "/r/ABC123", "/r/ABC123/projector"]);
  });
  it("uses the creation fallback for blank names and refuses overlong names", async () => {
    await updateRoomName("ABC123", "  ");
    expect(mocks.rpc).toHaveBeenCalledWith("update_room_name", { p_room_id: room.id, p_name: "Q&A" });
    mocks.rpc.mockClear();
    expect(await updateRoomName("ABC123", "x".repeat(81))).toHaveProperty("error");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("loads a snapshot without a mutation or question/participant details", async () => {
    mocks.rpc.mockResolvedValue({ data: { ...snapshot, body: "PRIVATE", participant: "SECRET" }, error: null });
    expect(await previewRoomModeration("ABC123")).toEqual({ confirmation: { ...snapshot, moderation: "manual" } });
    expect(mocks.rpc).toHaveBeenCalledWith("console_moderation_confirmation", { p_room_id: room.id, p_workspace_id: workspace.id });
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it("passes the confirmed digest to the locked SQL write and refreshes all surfaces", async () => {
    expect(await updateRoomModeration("ABC123", input)).toEqual({ ok: true });
    expect(mocks.rpc).toHaveBeenCalledWith("set_console_moderation", {
      p_room_id: room.id, p_workspace_id: workspace.id, p_moderation: "none",
      p_ai_allowance: undefined, p_pending_token: snapshot.pendingToken,
    });
    expect(mocks.revalidate).toHaveBeenCalledTimes(4);
  });
  it("uses the distinct confirmed AI waiting set and the current allowance", async () => {
    mocks.current.mockResolvedValue({ workspace, caller, entitlements: { aiQuestionLimit: 1000 } });
    expect(await updateRoomModeration("ABC123", { moderation: "ai", pendingToken: snapshot.aiToken })).toEqual({ ok: true });
    expect(mocks.rpc).toHaveBeenCalledWith("set_console_moderation", {
      p_room_id: room.id, p_workspace_id: workspace.id, p_moderation: "ai",
      p_ai_allowance: 1000, p_pending_token: snapshot.aiToken,
    });
  });
  it("returns a refreshed confirmation without retrying a stale write automatically", async () => {
    const fresh = { ...snapshot, pendingCount: 5, pendingToken: "b".repeat(32) };
    mocks.rpc.mockResolvedValue({ data: { applied: false, confirmation: fresh }, error: null });
    expect(await updateRoomModeration("ABC123", input)).toEqual({
      error: "The waiting questions changed. Review the updated count and confirm again.",
      confirmation: { ...fresh, moderation: "manual" },
    });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it("refuses missing/malformed confirmation tokens before calling SQL", async () => {
    for (const pendingToken of ["", "a".repeat(31), "z".repeat(32)]) {
      expect(await updateRoomModeration("ABC123", { ...input, pendingToken })).toHaveProperty("error");
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(roomModerationInput.safeParse({ ...input, moderation: "false" }).success).toBe(false);
    expect(moderationConfirmation.safeParse({ ...snapshot, pendingCount: -1 }).success).toBe(false);
  });
});
