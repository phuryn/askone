import { privateLinks } from "./support/private-links";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), resolve: vi.fn(), current: vi.fn(), caller: vi.fn(), limit: vi.fn(), origin: vi.fn(), from: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(() => { throw new Error("redirect"); }), notFound: () => { throw new Error("not-found"); } }));
vi.mock("@/lib/request", () => ({ assertSameOrigin: mocks.origin }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: mocks.rpc, from: mocks.from }) }));
vi.mock("@/lib/session", () => ({ currentCaller: mocks.caller }));
vi.mock("@/lib/rooms", () => ({ resolveRoom: mocks.resolve, resolveRoomById: mocks.resolve, currentWorkspace: mocks.current }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.limit }));
vi.mock("@/lib/organization-service", () => ({ verifiedEmail: vi.fn() }));
vi.mock("@/lib/env", () => ({ env: () => ({ APP_URL: "https://askone.example", PARTICIPANT_COOKIE_SECRET: "x".repeat(32) }) }));
import { advanceRoomAiReview, banParticipant, setPinned, markAnswered, saveQuestionAnswer, openRoom, closeRoom, reopenRoom,
  moderateConsoleQuestion, readHeldConsoleQuestions, undoConsoleModeration, updateRoomDescription, updateRoomName } from "@/app/actions";
import { ORGANIZATION_FIELD } from "@/lib/organization-binding";
const roomId = "00000000-0000-4000-8000-000000000001";
const actorId = "00000000-0000-4000-8000-000000000002";
const questionId = "00000000-0000-4000-8000-000000000003";
const workspace = { id: "workspace-a", kind: "organization", clerk_org_id: "org-a" };
beforeEach(() => {
  vi.clearAllMocks(); mocks.resolve.mockResolvedValue({ room: { id: roomId, code: "ABC123" }, workspace });
  mocks.current.mockResolvedValue({ workspace, caller: { userId: "user-a", orgId: "org-a", orgRole: "org:admin" } });
  mocks.rpc.mockResolvedValue({ data: "2026-09-20T12:00:00Z", error: null });
  mocks.limit.mockResolvedValue(null);
  mocks.origin.mockResolvedValue(undefined);
});
describe("actions use the authorized room and permission", () => {
  it.each(privateLinks)("rejects private room names and comments %s", async text => {
    expect(await updateRoomName("ABC123", text)).toMatchObject({ error: expect.stringMatching(/Remove/) });
    expect(await saveQuestionAnswer("ABC123", actorId, text)).toMatchObject({ error: expect.stringMatching(/Remove/) });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("refuses private links in member names and comments", async () => {
    const form = new FormData();
    form.set(ORGANIZATION_FIELD, "org-a");
    form.set("name", "askone.org/h/example");
    for (const result of [
      await openRoom({}, form),
      await updateRoomName("ABC123", "askone.org/h/example"),
      await updateRoomName("ABC123", "askone.org/k/example"),
      await saveQuestionAnswer("ABC123", actorId, "See https://askone.example/h/example"),
    ]) expect(result).toEqual({ error: expect.stringMatching(/Remove .*Keep link/i) });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("refuses room management and moderation writes when the member's bucket is exhausted", async () => {
    const refused = { error: "Please wait", retryAfter: 30 };
    mocks.limit.mockResolvedValue(refused);
    const form = new FormData(); form.set("roomId", roomId); form.set(ORGANIZATION_FIELD, "org-a");
    for (const action of [() => openRoom({}, form), () => closeRoom(form), () => reopenRoom({}, form),
      () => updateRoomDescription("ABC123", "test"), () => setPinned("ABC123", actorId, true),
      () => markAnswered("ABC123", actorId), () => saveQuestionAnswer("ABC123", actorId, "Written"),
      () => banParticipant("ABC123", actorId, questionId)]) {
      expect(await action()).toEqual(refused);
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.limit).toHaveBeenCalledWith(workspace.id, "user-a", "room", 30);
    expect(mocks.limit).toHaveBeenCalledWith(workspace.id, "user-a", "moderate", 120);
    expect(mocks.limit).toHaveBeenCalledWith(workspace.id, "user-a", "ban", 20);
  });
  it("passes the resolved room into the ban transaction even for a forged participant ID", async () => {
    expect(await banParticipant("ABC123", actorId, questionId)).toEqual({ ok: true, bannedUntil: "2026-09-20T12:00:00.000Z" });
    expect(mocks.rpc).toHaveBeenCalledWith("ban_question_author", { p_room_id: roomId, p_question_id: questionId, p_participant_id: actorId, p_banned_by: "user-a" });
  });
  it("explains refusals from a menu left open across a session change", async () => {
    mocks.rpc.mockResolvedValue({ error: { message: "question_earlier_session" } });
    for (const result of [await markAnswered("ABC123", questionId), await setPinned("ABC123", questionId, true),
      await saveQuestionAnswer("ABC123", questionId, "Public"), await saveQuestionAnswer("ABC123", questionId, "Public", true),
      await banParticipant("ABC123", actorId, questionId)]) {
      expect(result).toEqual({ error: "This question is from an earlier session." });
    }
  });
  it("refuses cross-workspace ban, pin and answer before a write", async () => {
    mocks.current.mockResolvedValue({ caller: { userId: "user-b", orgId: "org-b", orgRole: "org:admin" } });
    await expect(banParticipant("ABC123", actorId, questionId)).rejects.toThrow("Not allowed");
    await expect(setPinned("ABC123", actorId, true)).rejects.toThrow("Not allowed");
    await expect(markAnswered("ABC123", actorId)).rejects.toThrow("Not allowed");
    await expect(saveQuestionAnswer("ABC123", actorId, "Written")).rejects.toThrow("Not allowed");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("lets moderators pin and answer", async () => {
    mocks.current.mockResolvedValue({ workspace, caller: { userId: "mod-a", orgId: "org-a", orgRole: "org:moderator" } });
    await setPinned("ABC123", actorId, true); await markAnswered("ABC123", actorId);
    await saveQuestionAnswer("ABC123", actorId, "Written", true);
    expect(mocks.rpc).toHaveBeenLastCalledWith("save_question_answer", {
      p_room_id: roomId, p_question_id: actorId, p_answer: "Written", p_mark_answered: true,
    });
  });
  it("never saves a private reply once a colleague has moved its question into this session (round 71)", async () => {
    const read = (row: { status: string; session_id: string } | null) => {
      const query = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn().mockResolvedValue({ data: row, error: null }) };
      query.select.mockReturnValue(query); query.eq.mockReturnValue(query);
      mocks.from.mockReturnValue(query);
      return query;
    };
    mocks.resolve.mockResolvedValue({ room: { id: roomId, code: "ABC123", current_session_id: "now" }, workspace });
    for (const moved of [{ status: "approved", session_id: "now" }, { status: "pending", session_id: "now" },
      { status: "answered", session_id: "before" }]) {
      const query = read(moved);
      expect(await saveQuestionAnswer("ABC123", questionId, "Only for you", false, true))
        .toEqual({ error: expect.stringMatching(/moved into this session.*not saved/) });
      expect(mocks.from).toHaveBeenCalledWith("questions");
      expect(query.eq).toHaveBeenCalledWith("room_id", roomId);
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
    read({ status: "pending", session_id: "before" });
    await saveQuestionAnswer("ABC123", questionId, "Only for you", false, true);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("save_question_answer", {
      p_room_id: roomId, p_question_id: questionId, p_answer: "Only for you", p_mark_answered: false,
    });
    mocks.from.mockClear();
    await saveQuestionAnswer("ABC123", questionId, "For the room");
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("explains why a pending question cannot be commented on", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "question_not_commentable" } });
    expect(await saveQuestionAnswer("ABC123", actorId, "Wait for approval"))
      .toEqual({ error: "Approve the question before commenting." });
  });
  const consoleActions = [
    ["decide", () => moderateConsoleQuestion("ABC123", actorId, "approve")],
    ["undo", () => undoConsoleModeration("ABC123", actorId, roomId)],
    ["inspect", () => readHeldConsoleQuestions("ABC123", [actorId])],
    ["advance AI review", () => advanceRoomAiReview("ABC123", "2026-12-13T10:00:00Z")],
  ] as const;
  it.each(consoleActions)("checks Origin and refuses a foreign organization before %s", async (_label, run) => {
    const outsider = { userId: "user-b", orgId: "org-b", orgRole: "org:admin" };
    mocks.current.mockResolvedValue({ caller: outsider });
    mocks.caller.mockResolvedValue(outsider);
    mocks.origin.mockRejectedValueOnce(new Error("bad-origin"));
    await expect(run()).rejects.toThrow("bad-origin");
    expect(mocks.resolve).not.toHaveBeenCalled();
    await expect(run()).rejects.toThrow("Not allowed");
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("binds quick decisions and Undo to the verified room and moderating member", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { token: actorId, transaction: "101" }, error: null })
      .mockResolvedValueOnce({ data: "102", error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    expect(await moderateConsoleQuestion("ABC123", actorId, "recover")).toEqual({ receipt: { token: actorId, transaction: "101" } });
    expect(mocks.rpc).toHaveBeenLastCalledWith("change_console_question", {
      p_room_id: roomId, p_workspace_id: workspace.id, p_question_id: actorId, p_decision: "recover",
    });
    expect(await undoConsoleModeration("ABC123", actorId, actorId)).toEqual({ transaction: "102" });
    expect(mocks.rpc).toHaveBeenLastCalledWith("undo_console_question", {
      p_room_id: roomId, p_workspace_id: workspace.id, p_question_id: actorId, p_token: actorId,
    });
    expect(await moderateConsoleQuestion("ABC123", actorId, "approve")).toEqual({ error: "That question has already moved on." });
    expect(mocks.limit).toHaveBeenCalledWith(workspace.id, "user-a", "moderate", 120);
  });
});

describe("advanceRoomAiReview outcomes", () => {
  const code = "ABC123";
  const batch = "2026-12-13T10:00:00.123456Z";
  const room = { id: roomId, code, moderation: "ai", ai_review_batch: "2026-12-13T10:00:00.123456+00:00" };

  beforeEach(() => {
    mocks.resolve.mockResolvedValue({ room, workspace });
  });

  function candidate(body: string | null) {
    const query = {
      select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: body === null ? null : { id: actorId, body }, error: null }),
    };
    mocks.from.mockReturnValue(query);
  }

  it.each([
    { body: "Kurewski, when do we get the slides?", skipProvider: true, claim: "waiting", outcome: "blocklisted" },
    { body: "When do we get the slides?", skipProvider: false, claim: "waiting", outcome: "idle" },
    { body: "When do we get the slides?", skipProvider: false, claim: "ended", outcome: "ended" },
  ])("maps SQL $claim with p_skip_provider=$skipProvider to $outcome", async ({ body, skipProvider, claim, outcome }) => {
    candidate(body);
    mocks.rpc.mockResolvedValue({ data: { outcome: claim }, error: null });

    await expect(advanceRoomAiReview(code, batch)).resolves.toEqual({ outcome });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("claim_waiting_question", {
      p_room_id: roomId, p_workspace_id: workspace.id, p_question_id: actorId, p_batch: batch, p_skip_provider: skipProvider,
    });
  });

  it("distinguishes an empty candidate read from a busy claim", async () => {
    candidate(null);
    await expect(advanceRoomAiReview(code, batch)).resolves.toEqual({ outcome: "empty" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["the room leaves AI moderation", { moderation: "manual" }],
    ["the batch is cleared", { ai_review_batch: null }],
    ["the batch changes within the same millisecond", { ai_review_batch: "2026-12-13T10:00:00.123457+00:00" }],
  ])("ends before searching for a question when %s", async (_label, change) => {
    mocks.resolve.mockResolvedValue({ room: { ...room, ...change }, workspace });
    candidate(null);

    await expect(advanceRoomAiReview(code, batch)).resolves.toEqual({ outcome: "ended" });
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
