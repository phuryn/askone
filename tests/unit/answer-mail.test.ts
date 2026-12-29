import { afterEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/rooms/[code]/answer-send/route";
import { answerTransport, FakeAnswerTransport } from "@/lib/answer-mail/transport";
import { sendReadyAnswers } from "@/lib/answer-mail/send";
import { sendSummary } from "@/components/screens/SendAnswers";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), member: vi.fn(), caller: vi.fn(), limit: vi.fn(), origin: vi.fn(), getUser: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/app/actions", () => ({ saveQuestionAnswer: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/env", () => ({ env: () => ({ ...process.env, ANSWER_FOLLOWS: "off", PARTICIPANT_COOKIE_SECRET: "test-only" }) }));
vi.mock("@/lib/request", () => ({
  requestOrigin: () => "https://example.test", assertSameOrigin: mocks.origin, CrossOrigin: class extends Error {},
}));
vi.mock("@/lib/rooms", () => ({ resolveRoom: () => ({
  workspace: { id: "ws", kind: "organization", clerk_org_id: "org_A" }, room: { id: "room" },
}) }));
vi.mock("@/lib/session", () => ({ currentCaller: mocks.caller }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.limit }));
vi.mock("@clerk/nextjs/server", () => ({ clerkClient: () => ({
  organizations: { getOrganizationMembershipList: mocks.member }, users: { getUser: mocks.getUser },
}) }));

const admin = { userId: "user_admin", orgId: "org_A", orgRole: "org:admin" };
const member = { organization: { id: "org_A" }, publicUserData: { userId: admin.userId }, role: "org:admin" };
const request = new Request("https://example.test/rooms/ABCDEF/answer-send");
const context = { params: Promise.resolve({ code: "ABCDEF" }) };
const ready = { answers: 1, people: 1 };
const reservation = {
  ...ready, markOnly: 0, room: { code: "ABCDEF", name: "All hands" }, answered: 0,
  messages: [{ id: "attempt", group_id: "8a6141d6-0926-4d60-ad67-7cfe66e3c3a6", account: "user_private", questions: [
    { id: "q", question: "When?", comment: "April", status: "approved" },
  ] }],
};

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("admin answer delivery", () => {
  it.each([GET, POST])("refuses signed-out, moderator, foreign, revoked and unverifiable membership on %s", async handler => {
    for (const caller of [null, { ...admin, orgRole: "org:moderator" }, { ...admin, orgId: "org_B" }]) {
      mocks.caller.mockResolvedValue(caller);
      expect((await handler(request, context)).status).toBe(404);
    }
    expect(mocks.member).not.toHaveBeenCalled();
    expect(mocks.limit).not.toHaveBeenCalled();
    mocks.caller.mockResolvedValue(admin);
    for (const data of [[], [{ ...member, role: "org:moderator" }], [{ ...member, publicUserData: { userId: "user_other" } }]]) {
      mocks.member.mockResolvedValue({ data });
      expect((await handler(request, context)).status).toBe(404);
    }
    mocks.member.mockRejectedValue(new Error());
    expect((await handler(request, context)).status).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each([GET, POST])("limits before asking Clerk for live membership on %s", async handler => {
    mocks.caller.mockResolvedValue(admin);
    mocks.member.mockResolvedValue({ data: [member] });
    mocks.limit.mockResolvedValue({ retryAfter: 6 });
    expect((await handler(request, context)).status).toBe(429);
    expect(mocks.member).not.toHaveBeenCalled();
  });

  it.each(["workspace", "global"])("returns a %s refusal without dispatch", async limit => {
    mocks.caller.mockResolvedValue(admin);
    mocks.member.mockResolvedValue({ data: [member] });
    mocks.rpc.mockResolvedValue({ error: { code: "PT429", message: "answer_mail_" + limit + "_limit" } });
    const response = await POST(request, context);
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ limit });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.getUser).not.toHaveBeenCalled();
  });

  it("checks Origin and the room budget before reservation", async () => {
    const { CrossOrigin } = await import("@/lib/request");
    mocks.origin.mockRejectedValueOnce(new CrossOrigin());
    expect((await POST(request, context)).status).toBe(403);
    expect(mocks.caller).not.toHaveBeenCalled();
    mocks.caller.mockResolvedValue(admin);
    mocks.member.mockResolvedValue({ data: [member] });
    mocks.limit.mockResolvedValue({ retryAfter: 6 });
    expect((await POST(request, context)).status).toBe(429);
    expect(mocks.limit).toHaveBeenCalledWith("ws", "user_admin", "room", 30);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("projects only counts and public pairs on review, then sends with the fake and returns only totals", async () => {
    vi.stubEnv("ANSWER_POSTMARK_SERVER_TOKEN", "a-configured-token");
    vi.stubEnv("ANSWER_EMAIL_FROM", "sender@example.test");
    expect(answerTransport()).toBeInstanceOf(FakeAnswerTransport);
    const fake = vi.spyOn(FakeAnswerTransport.prototype, "send");
    mocks.caller.mockResolvedValue(admin);
    mocks.member.mockResolvedValue({ data: [member] });
    const pair = { question: "When?", answer: "April" };
    mocks.rpc.mockResolvedValueOnce({ data: {
      ...reservation, questions: [{ ...pair, account: "user_private", email: "private@example.test", people: 1 }],
    } }).mockResolvedValueOnce({ data: reservation }).mockResolvedValue({ data: true });
    expect(await (await GET(request, context)).json()).toEqual({ ...ready, questions: [pair] });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("preview_answer_send", expect.objectContaining({
      p_workspace_id: "ws", p_room_id: "room",
    }));
    const response = await POST(request, context);
    expect(await response.json()).toEqual({ sent: 1, sentAnswers: 1, failed: 0, failedAnswers: 0, skipped: 0 });
    expect(fake).toHaveBeenCalledExactlyOnceWith({
      stopUrl: expect.stringMatching(/^https:\/\/example\.test\/api\/answer-stop\/[\w-]{43}$/),
      sendId: "attempt", accountId: "user_private", room: reservation.room, answered: null,
      questions: [{ id: "q", question: "When?", answer: "April", url: "https://example.test/r/ABCDEF" }],
    }, expect.any(AbortSignal), expect.any(Function));
    fake.mockRestore();
  });

  it("refuses an incomplete or inconsistent preview", async () => {
    mocks.caller.mockResolvedValue(admin);
    mocks.member.mockResolvedValue({ data: [member] });
    for (const data of [ready, { ...ready, questions: [] }, { ...ready, questions: [{ question: "When?", answer: " " }] }]) {
      mocks.rpc.mockResolvedValueOnce({ data });
      expect((await GET(request, context)).status).toBe(503);
    }
  });

  it.each([null, "", " \t\n", "\u00a0"])("rejects a reservation with an unwritten answer (%j) before dispatch", async comment => {
    const message = reservation.messages[0];
    mocks.rpc.mockResolvedValueOnce({ data: { ...reservation, messages: [{
      ...message, questions: [{ ...message.questions[0], status: "answered", comment }],
    }] } });
    mocks.rpc.mockResolvedValue({ data: true });
    const send = vi.fn().mockResolvedValue({ result: "accepted", messageId: "fake" });
    await expect(sendReadyAnswers("ws", "room", { send })).rejects.toThrow(/comment/);
    expect(send).not.toHaveBeenCalled();
  });

  it("aborts a hung call and records a release even if the transport ignores cancellation", async () => {
    vi.useFakeTimers();
    mocks.rpc.mockResolvedValueOnce({ data: reservation }).mockResolvedValue({ data: true });
    const send = vi.fn(() => new Promise<never>(() => {}));
    const result = sendReadyAnswers("ws", "room", { send });
    await vi.advanceTimersByTimeAsync(8000);
    expect(await result).toEqual({ sent: 0, sentAnswers: 0, failed: 1, failedAnswers: 1, skipped: 0 });
    expect(mocks.rpc).toHaveBeenLastCalledWith("finish_answer_send", {
      p_room_id: "room", p_send_id: "attempt", p_result: "failed",
    });
  });

  it("refuses both routes without delivery configured", async () => {
    vi.stubEnv("ANSWER_MAIL_TEST_ENABLED", "0");
    expect(answerTransport()).toBeNull();
    for (const handler of [GET, POST]) expect((await handler(request, context)).status).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["http://localhost:3000", ""],
    ["http://127.0.0.1:3101", "development"],
    ["https://[::1]:3000", ""],
  ])("disables delivery on %s even with the Postmark pair and the fake off", async (url, environment) => {
    vi.stubEnv("APP_URL", url);
    vi.stubEnv("APP_ENVIRONMENT", environment);
    vi.stubEnv("NETLIFY", "");
    vi.stubEnv("ANSWER_MAIL_TEST_ENABLED", "0");
    vi.stubEnv("ANSWER_POSTMARK_SERVER_TOKEN", "unit-token");
    vi.stubEnv("ANSWER_EMAIL_FROM", "sender@example.test");
    const post = vi.fn();
    vi.stubGlobal("fetch", post);
    mocks.caller.mockResolvedValue(admin);
    mocks.member.mockResolvedValue({ data: [member] });
    expect(answerTransport()).toBeNull();
    for (const handler of [GET, POST]) expect((await handler(request, context)).status).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it("keeps real delivery on a hosted development site, where the owner's inbox check runs", () => {
    vi.stubEnv("APP_URL", "https://dev.example.test");
    vi.stubEnv("APP_ENVIRONMENT", "development");
    vi.stubEnv("NETLIFY", "");
    vi.stubEnv("ANSWER_MAIL_TEST_ENABLED", "0");
    vi.stubEnv("ANSWER_POSTMARK_SERVER_TOKEN", "unit-token");
    vi.stubEnv("ANSWER_EMAIL_FROM", "sender@example.test");
    const transport = answerTransport();
    expect(transport).not.toBeNull();
    expect(transport).not.toBeInstanceOf(FakeAnswerTransport);
  });

  it("uses the configured adapter and returns only aggregate failure and skip details", async () => {
    vi.stubEnv("APP_URL", "https://example.test");
    vi.stubEnv("APP_ENVIRONMENT", "");
    const requestMail = vi.fn().mockResolvedValue(Response.json({ ErrorCode: 412, Message: "private" }, { status: 422 }));
    vi.stubGlobal("fetch", requestMail);
    vi.stubEnv("ANSWER_MAIL_TEST_ENABLED", "0");
    vi.stubEnv("ANSWER_POSTMARK_SERVER_TOKEN", "unit-token");
    vi.stubEnv("ANSWER_EMAIL_FROM", "sender@example.test");
    mocks.caller.mockResolvedValue(admin);
    mocks.member.mockResolvedValue({ data: [member] });
    mocks.getUser.mockResolvedValueOnce({ emailAddresses: [] }).mockResolvedValueOnce({
      primaryEmailAddressId: "primary",
      emailAddresses: [{ id: "primary", emailAddress: "reader@example.test", verification: { status: "verified" } }],
    });
    mocks.rpc.mockResolvedValueOnce({ data: { ...reservation, messages: [...reservation.messages,
      { ...reservation.messages[0], account: "user_second", id: "another" }] } }).mockResolvedValue({ data: true });
    expect(await (await POST(request, context)).json()).toEqual({
      sent: 0, sentAnswers: 0, skipped: 1, failed: 1, failedAnswers: 1, configurationError: true,
    });
    expect(requestMail).toHaveBeenCalledOnce();
    expect(mocks.rpc).toHaveBeenCalledWith("finish_answer_send", {
      p_room_id: "room", p_send_id: "attempt", p_result: "missing", p_missing_account: "user_private",
    });
  });

  it("releases the unstarted queue once the request deadline cuts a call short", async () => {
    vi.useFakeTimers();
    const messages = Array.from({ length: 10 }, (_, i) => ({ ...reservation.messages[0], id: String(i) }));
    mocks.rpc.mockResolvedValueOnce({ data: { ...reservation, messages } }).mockResolvedValue({ data: true });
    const send = vi.fn(() => new Promise<never>(() => {}));
    const result = sendReadyAnswers("ws", "room", { send }, Date.now() - 44_000);
    await vi.advanceTimersByTimeAsync(1000);
    expect((await result).failed).toBe(10);
    expect(send).toHaveBeenCalledTimes(8);
    expect(mocks.rpc.mock.calls.slice(1).map(([, args]) => args.p_send_id).sort()).toEqual(messages.map(m => m.id));
  });

  it("reports partial and empty results without a separate retry control", () => {
    const empty = { sent: 0, sentAnswers: 0, failed: 0, failedAnswers: 0, skipped: 0 };
    expect(sendSummary({ ...empty, sent: 1, sentAnswers: 2, failed: 2, failedAnswers: 3 }))
      .toContain("Sent 2 new answers to 1 person. 3 answers for 2 people are still counted.");
    expect(sendSummary({ ...empty, failed: 1, failedAnswers: 1 })).toContain("1 answer for 1 person is still counted");
    expect(sendSummary({ ...empty, skipped: 1 })).toContain("1 person couldn’t receive email");
    expect(sendSummary({ ...empty, skipped: 3, failed: 1, failedAnswers: 1, configurationError: true }))
      .toMatch(/3 people couldn’t receive email.*Email isn’t working/);
    expect(sendSummary(empty)).toContain("Nothing was sent");
  });
});
