import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(), resolve: vi.fn(), limit: vi.fn(), origin: vi.fn(), visitor: vi.fn(),
  classify: vi.fn(), revalidate: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not-found"); }, redirect: () => { throw new Error("redirect"); } }));
vi.mock("@/lib/request", () => ({ assertSameOrigin: mocks.origin }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/rooms", () => ({ resolveRoom: mocks.resolve, resolveRoomById: mocks.resolve, currentWorkspace: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.limit }));
vi.mock("@/lib/close-email", () => ({ deliverCloseEmail: vi.fn(), recipientHash: () => "hash" }));
vi.mock("@/lib/visitor", () => ({
  requireVisitor: mocks.visitor, prepareVisitor: vi.fn(),
  CookiesRequired: class extends Error {}, ParticipantBanned: class extends Error {},
  RoomFull: class extends Error {}, RoomNotOpen: class extends Error {},
}));
// `moderationContext` is real on purpose: it is pure, it decides what the room
// description the action sends actually looks like, and a reimplementation here
// would be a second copy of the budget free to drift from the first.
vi.mock("@/lib/moderation-ai", async importOriginal => ({
  moderationContext: (await importOriginal<typeof import("@/lib/moderation-ai")>()).moderationContext,
  moderationClassifier: () => ({ classify: mocks.classify }),
  moderationStatus: (result: { kind: string; verdict?: string; confidence?: number }) =>
    result.kind !== "answered" || (result.confidence ?? 0) < 0.8 ? "pending" : result.verdict === "accept" ? "approved" : "hidden",
}));

import { askQuestion } from "@/app/actions";

const roomId = "00000000-0000-4000-8000-000000000001";
const questionId = "00000000-0000-4000-8000-000000000002";
const requestId = "00000000-0000-4000-8000-000000000003";
const claimId = "00000000-0000-4000-8000-000000000004";
const claimArgs = { p_room_id: roomId, p_question_id: questionId, p_claim_id: claimId };
const room = {
  id: roomId, code: "ABC123", name: "Product discovery workshop",
  description: "Prioritising discovery interviews", status: "open",
  moderation: "ai", moderated: true, ai_question_allowance: 1_000,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.origin.mockResolvedValue(undefined);
  mocks.resolve.mockResolvedValue({ room, workspace: { id: "workspace-a" } });
  mocks.visitor.mockResolvedValue({ id: "visitor-a", tokenHash: "visitor-hash" });
  mocks.limit.mockResolvedValue(null);
  mocks.rpc.mockImplementation((name: string, args: { p_status?: string; p_skip_provider?: boolean }) => {
    if (name === "ask_question") return Promise.resolve({ data: {
      id: questionId, status: "pending", moderation_source: "ai", ai_decided_at: null,
    }, error: null });
    if (name === "claim_ai_moderation") return Promise.resolve({
      data: [{ claim_id: args.p_skip_provider ? null : claimId, status: "pending" }], error: null,
    });
    if (name === "finish_ai_moderation_claim") return Promise.resolve({ data: { status: args.p_status ?? "pending" }, error: null });
    throw new Error(`Unexpected RPC ${name}`);
  });
});

describe("AI moderation inside ask", () => {
  it("removes NUL before the question reaches the database or classifier", async () => {
    mocks.classify.mockResolvedValue({ kind: "answered", verdict: "accept", confidence: 0.99 });
    await expect(askQuestion(room.code, "What is the\u0000 date?", requestId)).resolves.toEqual({ ok: true, pending: false });
    expect(mocks.rpc).toHaveBeenCalledWith("ask_question", expect.objectContaining({ p_body: "What is the date?" }));
    expect(mocks.classify).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ question: "What is the date?" }));
  });

  it("refuses a question made of controls before admission, the ask budget or an RPC", async () => {
    await expect(askQuestion(room.code, " \u0000\u009b ", requestId)).resolves.toHaveProperty("error");
    expect(mocks.visitor).not.toHaveBeenCalled();
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.classify).not.toHaveBeenCalled();
  });

  it("only sends one classification when a concurrent retry gets no dispatch claim", async () => {
    let reservations = 0;
    mocks.classify.mockResolvedValue({ kind: "answered", verdict: "accept", confidence: 0.99 });
    const usual = mocks.rpc.getMockImplementation()!;
    mocks.rpc.mockImplementation((name: string, args: { p_status?: string }) => {
      if (name === "claim_ai_moderation") {
        return Promise.resolve({ data: [{ claim_id: ++reservations === 1 ? requestId : null, status: "pending" }], error: null });
      }
      if (name === "finish_ai_moderation_claim") return Promise.resolve({ data: { status: args.p_status }, error: null });
      return usual(name, args);
    });

    await Promise.all([
      askQuestion("ABC123", "A question?", requestId),
      askQuestion("ABC123", "A question?", requestId),
    ]);
    expect(mocks.classify).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an answered verdict", { kind: "answered", verdict: "accept", confidence: 0.99 }],
    ["an unavailable result", { kind: "unavailable", reason: "timeout" }],
  ])("lets %s finish quietly after a moderator deletes the question", async (_label, verdict) => {
    mocks.classify.mockResolvedValue(verdict);
    const usual = mocks.rpc.getMockImplementation()!;
    mocks.rpc.mockImplementation((name, args) => {
      if (name === "finish_ai_moderation_claim") return {
        data: null, error: { code: "P0002", message: "question_not_moderatable" },
      };
      return usual(name, args);
    });

    await expect(askQuestion("ABC123", "A question?", requestId)).resolves.toEqual({ ok: true, pending: false });
    expect(mocks.rpc).toHaveBeenLastCalledWith("finish_ai_moderation_claim", expect.objectContaining(claimArgs));
    expect(mocks.revalidate).toHaveBeenCalledWith("/r/ABC123");
  });

  it("still surfaces unexpected classifier write failures", async () => {
    mocks.classify.mockResolvedValue({ kind: "unavailable" });
    const error = { code: "XX000", message: "unexpected" };
    const usual = mocks.rpc.getMockImplementation()!;
    mocks.rpc.mockImplementation((name, args) =>
      name === "finish_ai_moderation_claim" ? { data: null, error } : usual(name, args));

    await expect(askQuestion("ABC123", "A question?", requestId)).rejects.toBe(error);
  });

  it.each([
    [{ kind: "answered", verdict: "accept", confidence: 0.99, probability: 0.99, model: "typesafe/jev-1.13-build" }, "approved", false],
    [{ kind: "answered", verdict: "reject", confidence: 0.94, probability: 0.94, model: "typesafe/jev-1.13-build" }, "hidden", false],
    [{ kind: "answered", verdict: "reject", confidence: 0.56, probability: 0.56, model: "typesafe/jev-1.13-build" }, "pending", true],
  ] as const)("records an answered verdict as %s", async (answer, expectedStatus, pending) => {
    mocks.classify.mockResolvedValue(answer);
    expect(await askQuestion("ABC123", "How many interviews before we trust a pattern?", requestId))
      .toEqual({ ok: true, pending });
    expect(mocks.classify).toHaveBeenCalledWith({
      room: room.name, description: room.description, question: "How many interviews before we trust a pattern?",
    });
    expect(mocks.rpc).toHaveBeenCalledWith("finish_ai_moderation_claim", {
      ...claimArgs, p_status: expectedStatus,
      p_model: answer.model, p_probability: answer.probability,
    });
  });

  it.each([
    { kind: "unavailable", reason: "timeout" },
    { kind: "unavailable", reason: "http", status: 429 },
    { kind: "unavailable", reason: "http", status: 529 },
  ])("releases an allowance reservation and leaves $reason/$status pending", async result => {
    mocks.classify.mockResolvedValue(result);
    expect(await askQuestion("ABC123", "A question?", requestId)).toEqual({ ok: true, pending: true });
    expect(mocks.rpc).toHaveBeenLastCalledWith("finish_ai_moderation_claim", claimArgs);
  });

  // The model reads a listed word used as a form of address as somebody's name
  // and publishes it (measured 2026-09-25, 10 of 12). The real list, not a
  // mock: the rule is only as good as the entries it holds.
  it("holds a question with a listed word for a person, without asking the provider", async () => {
    expect(await askQuestion("ABC123", "Kure\u200bwski, when do we get the slides?", requestId)).toEqual({ ok: true, pending: true });
    expect(mocks.classify).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenLastCalledWith("claim_ai_moderation", {
      p_room_id: roomId, p_question_id: questionId, p_skip_provider: true,
    });
  });

  it("writes the cleaned question and gives the classifier that same text", async () => {
    const text = "Zażółć 👩🏽‍💻 Україна?";
    mocks.resolve.mockResolvedValueOnce({
      room: { ...room, name: "Product \u202ediscovery workshop", description: "Prioritising discovery\u200b interviews" },
      workspace: { id: "workspace-a" },
    });
    mocks.classify.mockResolvedValue({ kind: "unavailable" });
    await expect(askQuestion("ABC123", "\u202eZażółć 👩🏽‍💻 Укра\u200bїна?", requestId))
      .resolves.toEqual({ ok: true, pending: true });
    expect(mocks.rpc).toHaveBeenCalledWith("ask_question", expect.objectContaining({ p_body: text }));
    expect(mocks.classify).toHaveBeenCalledExactlyOnceWith({ room: room.name, description: room.description, question: text });
  });

  it("classifies a question whose word only contains a listed one", async () => {
    mocks.classify.mockResolvedValue({ kind: "answered", verdict: "accept", confidence: 0.99, probability: 0.99, model: "m" });
    expect(await askQuestion("ABC123", "Will Mr Chujewski present the roadmap?", requestId)).toEqual({ ok: true, pending: false });
    expect(mocks.classify).toHaveBeenCalledTimes(1);
  });

  it("spends a malformed model answer but holds it without invented metadata", async () => {
    mocks.classify.mockResolvedValue({ kind: "malformed" });
    expect(await askQuestion("ABC123", "A question?", requestId)).toEqual({ ok: true, pending: true });
    expect(mocks.rpc).toHaveBeenCalledWith("finish_ai_moderation_claim", {
      ...claimArgs, p_status: "pending",
    });
  });

  it("does not call the provider when the transaction says the allowance was exhausted", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: {
      id: questionId, status: "pending", moderation_source: "person", ai_decided_at: null,
    }, error: null });
    expect(await askQuestion("ABC123", "A question?", requestId)).toEqual({ ok: true, pending: true });
    expect(mocks.classify).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });

  it("keeps a globally capped question pending when the claim is refused", async () => {
    const usual = mocks.rpc.getMockImplementation()!;
    mocks.rpc.mockImplementation((name, args) => name === "claim_ai_moderation"
      ? { data: [{ claim_id: null, status: "pending" }], error: null } : usual(name, args));

    expect(await askQuestion("ABC123", "A question?", requestId)).toEqual({ ok: true, pending: true });
    expect(mocks.classify).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });
});
