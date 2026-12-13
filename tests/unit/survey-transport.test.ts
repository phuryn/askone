import { beforeEach, describe, expect, it, vi } from "vitest";

// Real HTTP body/schema/status handling with mocked actions, snapshot and Origin.
const mocks = vi.hoisted(() => ({ answer: vi.fn(), ask: vi.fn(), name: vi.fn(), origin: vi.fn(), state: vi.fn() }));
vi.mock("@/app/actions", () => ({
  answerSurvey: mocks.answer, answerWordCloud: mocks.answer, askQuestion: mocks.ask, setVote: vi.fn(), setDisplayName: mocks.name,
}));
vi.mock("@/lib/request", () => ({ assertSameOrigin: mocks.origin }));
vi.mock("@/lib/visitor", () => ({ prepareVisitor: vi.fn() }));
vi.mock("@/lib/rooms", () => ({ audienceRoomView: mocks.state }));
import { POST } from "@/app/r/[code]/participate/route";
const surveyId = "00000000-0000-4000-8000-000000000001";
const optionId = "00000000-0000-4000-8000-000000000002";
const otherOptionId = "00000000-0000-4000-8000-000000000003";
const payload = { action: "answer", surveyId, optionIds: [optionId] };
const choiceSurvey = {
  id: surveyId, kind: "choice", mode: "single", question: "Which topic?", status: "live",
  options: [{ id: optionId, label: "Design", position: 1 }, { id: otherOptionId, label: "Delivery", position: 2 }],
  mine: [optionId], disclosure: { state: "visible", aggregate: { respondents: 1,
    options: [{ id: optionId, label: "Design", position: 1, count: 1 }, { id: otherOptionId, label: "Delivery", position: 2, count: 0 }] } },
};
const cloudSurvey = {
  id: surveyId, kind: "word_cloud", mode: null, question: "One word?", status: "live", answered: true,
  disclosure: { state: "visible", aggregate: { respondents: 1, words: [{ word: "Clear thinking", count: 1 }] } },
};
function post(data: unknown = payload, code = "ABC123") {
  return POST(new Request(`https://askone.example/r/${code}/participate`, { method: "POST", body: JSON.stringify(data) }), { params: Promise.resolve({ code }) });
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.answer.mockResolvedValue({ ok: true, survey: null });
  mocks.ask.mockResolvedValue({ ok: true });
  mocks.name.mockResolvedValue({ ok: true });
  mocks.origin.mockResolvedValue(undefined);
});

it("admits raw name and question input when its cleaned text fits, and keeps explicit name clearing", async () => {
  const text = "x".repeat(300) + "\u200b";
  const name = "x".repeat(24) + "\u202e";
  expect((await post({ action: "ask", text, requestId: surveyId })).status).toBe(200);
  expect(mocks.ask).toHaveBeenCalledExactlyOnceWith("ABC123", text, surveyId, undefined);
  expect((await post({ action: "name", name })).status).toBe(200);
  expect((await post({ action: "name", name: "" })).status).toBe(200);
  expect((await post({ action: "name", name: "\ufeff" })).status).toBe(400);
  expect(mocks.name.mock.calls).toEqual([["ABC123", name, undefined], ["ABC123", "", undefined]]);
});

describe("anonymous answer transport", () => {
  it("returns the public word-cloud snapshot and no adjacent action fields", async () => {
    mocks.answer.mockResolvedValue({ ok: true, survey: cloudSurvey, words: ["secret"], participantId: "secret" });
    const response = await post({ action: "word_cloud", surveyId, text: " Clear\n thinking ", participantId: "forged" });
    expect(response.status).toBe(200); expect(await response.json()).toEqual({ ok: true, survey: cloudSurvey });
    expect(mocks.answer).toHaveBeenCalledWith("ABC123", surveyId, "Clear thinking", true, undefined);
  });
  it.each(["", "x".repeat(41), "\n\t"])("bounds cloud text before dispatch: %j", async text => {
    expect((await post({ action: "word_cloud", surveyId, text })).status).toBe(400);
    expect(mocks.answer).not.toHaveBeenCalled();
  });
  it("returns exactly the public choice snapshot and ignores supplied actor/room/count fields", async () => {
    // The positive survey pin matters as much as the absences: returning only
    // `{ ok: true }` was the old contract and delayed these bars until a poll.
    // Extra action fields still cannot widen the HTTP response around it.
    mocks.answer.mockResolvedValue({ ok: true, survey: choiceSurvey, respondents: 99, options: [{ count: 99 }] });
    const response = await post({ ...payload, participantId: "forged", roomId: "foreign", respondents: 99 });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, survey: choiceSurvey });
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.answer).toHaveBeenCalledWith("ABC123", surveyId, [optionId], true, undefined);
  });

  it("uses a single fresh private read for a current client's answer receipt", async () => {
    const state = { surveys: [choiceSurvey] };
    mocks.answer.mockResolvedValue({ ok: true, survey: null, participantId: "private-column" });
    mocks.state.mockResolvedValue(state);
    const response = await post({ ...payload, offer: "plugins", feed: { sort: "recent", view: "answered", cursor: null } });
    expect(mocks.answer).toHaveBeenCalledExactlyOnceWith("ABC123", surveyId, [optionId], false, "plugins");
    expect(mocks.state).toHaveBeenCalledExactlyOnceWith("ABC123", { sort: "recent", cursor: null }, "answered");
    expect(await response.json()).toEqual({ ok: true, state });
  });

  it("allows an action with an unfamiliar offer field to reach admission", async () => {
    const offer = { variant: "today" };
    expect((await post({ ...payload, offer })).status).toBe(200);
    expect(mocks.answer).toHaveBeenCalledExactlyOnceWith("ABC123", surveyId, [optionId], true, offer);
  });

  it.each([{ surveyId: "invalid" }, { optionIds: [] }, { optionIds: [optionId, optionId] }, { optionIds: [null] }, { optionIds: Array(9).fill(optionId) }])("refuses malformed answers %j before dispatch", async patch => {
    expect((await post({ ...payload, ...patch })).status).toBe(400);
    expect(mocks.answer).not.toHaveBeenCalled();
  });

  it("returns both audience refusal sentences without counts", async () => {
    for (const error of ["This survey has closed.", "You already answered this one."]) {
      mocks.answer.mockResolvedValue({ error });
      const response = await post();
      expect(response.status).toBe(400); expect(await response.json()).toEqual({ error });
    }
  });

  it("carries the answer bucket retry delay on HTTP 429", async () => {
    mocks.answer.mockResolvedValue({ error: "Wait", retryAfter: 12 });
    const response = await post();
    expect(response.status).toBe(429); expect(response.headers.get("Retry-After")).toBe("12");
    expect(await response.json()).toEqual({ error: "Wait", retryAfter: 12 });
  });

  it("refuses an invalid Origin, invalid code, and an oversized body before the action", async () => {
    mocks.origin.mockRejectedValueOnce(new Error("foreign"));
    expect((await post()).status).toBe(403);
    expect((await post(payload, "invalid-code")).status).toBe(404);
    expect((await post({ ...payload, padding: "x".repeat(4097) })).status).toBe(413);
    expect(mocks.answer).not.toHaveBeenCalled();
  });
});
