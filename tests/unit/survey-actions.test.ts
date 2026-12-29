import { privateLinks } from "./support/private-links";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Real actions, permission map and schemas. Database/session/origin/visitor
// adapters are mocked; SQL races and constraints live in integration/surveys*.
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), eq: vi.fn(), surveyRead: vi.fn(), classifyWordCloud: vi.fn(), resolve: vi.fn(), view: vi.fn(), current: vi.fn(), limit: vi.fn(), origin: vi.fn(), visitor: vi.fn(), revalidate: vi.fn() }));
vi.mock("server-only", () => ({}));
// The host-text link check reads APP_URL; the public tree has no .env.
vi.mock("@/lib/env", () => ({ env: () => ({ APP_URL: "https://askone.test" }) }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(() => { throw new Error("redirect"); }), notFound: vi.fn(() => { throw new Error("not-found"); }) }));
vi.mock("@/lib/request", () => ({ assertSameOrigin: mocks.origin }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: mocks.rpc, from: mocks.from }) }));
vi.mock("@/lib/rooms", () => ({ resolveRoom: mocks.resolve, resolveRoomById: mocks.resolve, roomView: mocks.view, currentWorkspace: mocks.current }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.limit }));
vi.mock("@/lib/moderation-ai", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/moderation-ai")>(),
  moderationClassifier: () => ({ classifyWordCloud: mocks.classifyWordCloud }),
}));
vi.mock("@/lib/close-email", () => ({ deliverCloseEmail: vi.fn(), recipientHash: () => "hash" }));
vi.mock("@/lib/visitor", () => ({ requireVisitor: mocks.visitor, prepareVisitor: vi.fn(),
  CookiesRequired: class extends Error {}, ParticipantBanned: class extends Error {}, RoomFull: class extends Error {}, RoomNotOpen: class extends Error {},
}));

import { answerSurvey, answerWordCloud, hideSurveyText, closeSurvey, createSurvey, deleteSurvey, launchSurvey, setSurveyResultsPublic, updateSurvey } from "@/app/actions";
import { FREE } from "@/lib/plan";
import type { SurveyInput } from "@/lib/validation";
import { surveyWriteArgs } from "@/lib/validation";

const roomId = "00000000-0000-4000-8000-000000000001";
const surveyId = "00000000-0000-4000-8000-000000000002";
const requestId = "00000000-0000-4000-8000-000000000003";
const optionId = "00000000-0000-4000-8000-000000000004";
const otherOptionId = "00000000-0000-4000-8000-000000000005";
const workspace = { id: "workspace-a", kind: "organization", clerk_org_id: "org-a" };
const caller = { userId: "user-a", orgId: "org-a", orgRole: "org:admin" };
const room = { id: roomId, code: "ABC123", status: "open" };
const input: SurveyInput = { kind: "choice", correctOption: null, question: "Which topic?", mode: "single", resultsPublic: false, options: ["Design", "Delivery"] };
const choiceSurvey = {
  id: surveyId, kind: "choice" as const, mode: "single" as const, question: "Which topic?", status: "live" as const,
  options: [{ id: optionId, label: "Design", position: 1 }, { id: otherOptionId, label: "Delivery", position: 2 }],
  mine: [optionId], disclosure: { state: "private" as const },
};
const cloudSurvey = {
  id: surveyId, kind: "word_cloud" as const, mode: null, question: "One word?", status: "live" as const, answered: true,
  disclosure: { state: "visible" as const, aggregate: { respondents: 1, words: [{ word: "Clear thinking", count: 1 }] } },
};
const confidentAccept = { kind: "answered", verdict: "accept", confidence: 0.99, probability: 0.99, model: "test" } as const;
const liveCloud = { kind: "word_cloud", status: "live", survey_text_answers: [] };
const cloudRefusal = "That response wasn’t accepted. Try a different word or phrase.";
const cloudRetry = "Response screening is temporarily unavailable. Try again later.";
const management = [
  ["hide_survey_text", () => hideSurveyText("ABC123", surveyId, optionId)],
  ["create_survey", () => createSurvey("ABC123", input, requestId)],
  ["update_survey", () => updateSurvey("ABC123", surveyId, input)],
  ["set_survey_results_public", () => setSurveyResultsPublic("ABC123", surveyId, true)],
  ["launch_survey", () => launchSurvey("ABC123", surveyId)],
  ["close_survey", () => closeSurvey("ABC123", surveyId)],
  ["delete_survey", () => deleteSurvey("ABC123", surveyId)],
] as const;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolve.mockResolvedValue({ room, workspace });
  mocks.view.mockResolvedValue({ surveys: [] });
  mocks.current.mockResolvedValue({ workspace, caller, entitlements: FREE });
  mocks.rpc.mockImplementation(async (name: string) => ({ data: name === "reserve_name_screening" ? "reserved" : null, error: null }));
  mocks.origin.mockResolvedValue(undefined);
  mocks.limit.mockResolvedValue(null);
  mocks.visitor.mockResolvedValue({ id: "participant-a", tokenHash: "returned-token", displayName: null });
  mocks.from.mockReturnValue({ select: vi.fn().mockReturnThis(), eq: mocks.eq.mockReturnThis(), maybeSingle: mocks.surveyRead });
  mocks.surveyRead.mockResolvedValue({ data: { id: surveyId, room_id: roomId, ...liveCloud }, error: null });
  mocks.classifyWordCloud.mockResolvedValue(confidentAccept);
});

describe("room-bound survey lifecycle actions", () => {
  it.each(privateLinks)("rejects private member survey text %s", async text => {
    expect(await createSurvey("ABC123", { ...input, question: text }, requestId))
      .toEqual({ error: expect.stringMatching(/Remove/) });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("refuses private links in a new draft and an edited rating label", async () => {
    expect(await createSurvey("ABC123", { ...input, question: "See ASKONE.ORG/H/example" }, requestId))
      .toEqual({ error: expect.stringMatching(/Remove .*Keep link/i) });
    expect(await updateSurvey("ABC123", surveyId, {
      kind: "rating", mode: "single", range: 5, question: "How was it?", resultsPublic: false,
      ratingMinLabel: "http://askone.org/k/example", ratingMaxLabel: "Great",
    })).toEqual({ error: expect.stringMatching(/Remove .*Keep link/i) });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each(management)("%s permits moderators and passes the resolved room into SQL", async (rpc, action) => {
    mocks.current.mockResolvedValue({ workspace, caller: { ...caller, orgRole: "org:moderator" }, entitlements: FREE });
    expect(await action()).toEqual({ ok: true });
    expect(mocks.rpc).toHaveBeenCalledWith(rpc, expect.objectContaining({ p_room_id: roomId }));
    if (rpc !== "create_survey") expect(mocks.rpc.mock.calls[0][1].p_survey_id).toBe(surveyId);
    expect(mocks.limit).toHaveBeenCalledWith(workspace.id, caller.userId, "surveys", 60);
    expect(mocks.visitor).not.toHaveBeenCalled();
  });

  it.each(management)("%s returns the same 404 for foreign and missing rooms before spending quota", async (_rpc, action) => {
    mocks.current.mockResolvedValue({ workspace, caller: { ...caller, orgId: "org-b" }, entitlements: FREE });
    await expect(action()).rejects.toThrow("not-found");
    mocks.resolve.mockResolvedValue(null);
    await expect(action()).rejects.toThrow("not-found");
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each(management)("%s refuses unmapped roles and forwards structured authorized throttling", async (_rpc, action) => {
    mocks.current.mockResolvedValue({ workspace, caller: { ...caller, orgRole: "org:member" }, entitlements: FREE });
    await expect(action()).rejects.toThrow("not-found");
    expect(mocks.limit).not.toHaveBeenCalled();
    mocks.current.mockResolvedValue({ workspace, caller, entitlements: FREE });
    mocks.limit.mockResolvedValue({ error: "Wait", retryAfter: 17 });
    expect(await action()).toEqual({ error: "Wait", retryAfter: 17 });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each(management)("%s checks Origin before a write or bucket consumption", async (_rpc, action) => {
    mocks.origin.mockRejectedValueOnce(new Error("bad-origin"));
    await expect(action()).rejects.toThrow("bad-origin");
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each(management)("%s maps an SQL missing target to the same member 404", async (_rpc, action) => {
    mocks.rpc.mockResolvedValue({ error: { code: "PT404", message: "survey_not_found" } });
    await expect(action()).rejects.toThrow("not-found");
  });

  it("uses the request id unchanged on an uncertain retry, even when draft fields changed on the server", async () => {
    mocks.rpc.mockRejectedValueOnce(new Error("connection lost"));
    await expect(createSurvey("ABC123", input, requestId)).rejects.toThrow("connection lost");
    mocks.rpc.mockResolvedValue({ data: { question: "Edited since creation", status: "live" }, error: null });
    expect(await createSurvey("ABC123", input, requestId)).toEqual({ ok: true });
    for (const [name, args] of mocks.rpc.mock.calls) {
      expect(name).toBe("create_survey");
      expect(args).toEqual({ p_room_id: roomId, ...surveyWriteArgs(input), p_request_id: requestId });
    }
  });

  it("validates both draft write paths before calling SQL", async () => {
    const bad = { ...input, options: ["same", " same "] };
    expect(await createSurvey("ABC123", bad, requestId)).toHaveProperty("error");
    expect(await updateSurvey("ABC123", surveyId, bad)).toHaveProperty("error");
    expect(await createSurvey("ABC123", input, "not-a-uuid")).toHaveProperty("error");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["survey_limit_reached", "50"],
    ["survey_not_draft", "draft"],
    ["survey_not_live", "live"],
  ])("returns a useful lifecycle refusal for %s", async (message, expected) => {
    mocks.rpc.mockResolvedValue({ error: { code: "P0001", message } });
    const result = await createSurvey("ABC123", input, requestId);
    expect("error" in result && result.error.toLowerCase()).toContain(expected.toLowerCase());
  });

  it("does not retain the removed one-live constraint error mapping", async () => {
    const removed = { code: "23505", message: "surveys_one_live_per_room" };
    mocks.rpc.mockResolvedValue({ error: removed });
    await expect(launchSurvey("ABC123", surveyId)).rejects.toBe(removed);
  });
});

describe("anonymous survey answer", () => {
  it.each([["organization", "none"], ["organization", "ai"], ["organization", "manual"], ["zoom", "ai"]])(
    "screens a normalized word before writing in a %s room with %s moderation", async (kind, moderation) => {
      mocks.resolve.mockResolvedValue({ room: { ...room, moderation }, workspace: { ...workspace, kind } });
      expect(await answerWordCloud("ABC123", surveyId, "  more\tcoffee  ")).toHaveProperty("ok", true);
      expect(mocks.rpc).toHaveBeenNthCalledWith(1, "reserve_name_screening", {
        p_workspace_id: workspace.id, p_room_id: roomId, p_participant_id: "participant-a",
      });
      expect(mocks.classifyWordCloud).toHaveBeenCalledExactlyOnceWith({ response: "more coffee" });
      expect(mocks.rpc).toHaveBeenNthCalledWith(2, "answer_word_cloud", {
        p_survey_id: surveyId, p_participant_id: "participant-a", p_text: "more coffee",
      });
      expect(mocks.rpc.mock.invocationCallOrder[0]).toBeLessThan(mocks.classifyWordCloud.mock.invocationCallOrder[0]);
      expect(mocks.classifyWordCloud.mock.invocationCallOrder[0]).toBeLessThan(mocks.rpc.mock.invocationCallOrder[1]);
    },
  );
  it("refuses a blocklisted word with no reservation, vendor call, answer or sanction", async () => {
    expect(await answerWordCloud("ABC123", surveyId, "More durna")).toEqual({ error: cloudRefusal });
    expect(mocks.classifyWordCloud).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it.each([
    ["provider outage", { kind: "unavailable", reason: "http", status: 503 }, cloudRetry],
    ["malformed classifier answer", { kind: "malformed" }, cloudRetry],
    ["low-confidence accept", { ...confidentAccept, confidence: 0.51 }, cloudRefusal],
    ["confident reject", { ...confidentAccept, verdict: "reject" }, cloudRefusal],
  ] as const)("refuses %s without answering or sanctioning, then lets the same visitor answer", async (_label, result, error) => {
    mocks.classifyWordCloud.mockResolvedValueOnce(result);
    expect(await answerWordCloud("ABC123", surveyId, "My first response")).toEqual({ error });
    expect(mocks.classifyWordCloud).toHaveBeenCalledOnce();
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual(["reserve_name_screening"]);
    expect(mocks.revalidate).not.toHaveBeenCalled();
    expect(await answerWordCloud("ABC123", surveyId, "A calmer response")).toHaveProperty("ok", true);
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual(["reserve_name_screening", "reserve_name_screening", "answer_word_cloud"]);
    expect(mocks.rpc).toHaveBeenLastCalledWith("answer_word_cloud", {
      p_survey_id: surveyId, p_participant_id: "participant-a", p_text: "A calmer response",
    });
  });
  it.each(["workspace_limit", "global_limit", "room_changed"])("refuses %s before the vendor or any write to the answer or participant", async data => {
    mocks.rpc.mockResolvedValueOnce({ data, error: null });
    expect(await answerWordCloud("ABC123", surveyId, "Clear")).toEqual({ error: cloudRetry });
    expect(mocks.classifyWordCloud).not.toHaveBeenCalled();
    expect(mocks.rpc.mock.calls.map(([name]) => name)).toEqual(["reserve_name_screening"]);
  });
  it("accepts an identical stored word without re-screening, and refuses edits without spending", async () => {
    mocks.surveyRead.mockResolvedValue({ data: { ...liveCloud, survey_text_answers: [{ body: "durna" }] }, error: null });
    mocks.view.mockResolvedValue({ surveys: [cloudSurvey] });
    expect(await answerWordCloud("ABC123", surveyId, "  durna ")).toEqual({ ok: true, survey: cloudSurvey });
    expect(await answerWordCloud("ABC123", surveyId, "Clear")).toEqual({ error: "You already answered this one." });
    expect(mocks.classifyWordCloud).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it.each([null, { ...liveCloud, kind: "choice" }, { ...liveCloud, status: "closed" }])(
    "keeps ineligible surveys out of the spend budget: %j", async data => {
      mocks.surveyRead.mockResolvedValue({ data, error: null });
      const answer = answerWordCloud("ABC123", surveyId, "Clear");
      if (data) expect(await answer).toHaveProperty("error");
      else await expect(answer).rejects.toThrow("not-found");
      expect(mocks.eq).toHaveBeenCalledWith("room_id", roomId);
      expect(mocks.eq).toHaveBeenCalledWith("survey_text_answers.participant_id", "participant-a");
      expect(mocks.classifyWordCloud).not.toHaveBeenCalled();
      expect(mocks.rpc).not.toHaveBeenCalled();
    },
  );
  it("normalizes word-cloud text, derives the participant and returns its public snapshot", async () => {
    mocks.view.mockResolvedValue({ surveys: [cloudSurvey] });
    expect(await answerWordCloud("ABC123", surveyId, "  Cl\u202eear\n\u00a0 thinking ")).toEqual({ ok: true, survey: cloudSurvey });
    expect(mocks.rpc).toHaveBeenCalledWith("answer_word_cloud", { p_survey_id: surveyId, p_participant_id: "participant-a", p_text: "Clear thinking" });
    expect(mocks.limit).toHaveBeenCalledWith(workspace.id, "returned-token", "answer", 30);
    expect(mocks.view).toHaveBeenCalledExactlyOnceWith("ABC123");
    expect(mocks.current).not.toHaveBeenCalled();
  });
  it.each(["", "x".repeat(41), "\n\t", "\u200b\u202e"])("refuses invalid cloud text before admission: %j", async text => {
    expect(await answerWordCloud("ABC123", surveyId, text)).toHaveProperty("error");
    expect(mocks.visitor).not.toHaveBeenCalled(); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it.each(["participant_banned", "room_not_open", "survey_not_live", "already_answered", "invalid_survey_text"])("maps cloud refusal %s", async message => {
    mocks.rpc.mockImplementation(async (name: string) => name === "reserve_name_screening"
      ? { data: "reserved", error: null }
      : { error: { code: "P0001", message } });
    expect(await answerWordCloud("ABC123", surveyId, "Clear")).toHaveProperty("error");
  });
  it("cloud answers check origin and preserve foreign-survey 404s", async () => {
    mocks.origin.mockRejectedValueOnce(new Error("bad-origin"));
    await expect(answerWordCloud("ABC123", surveyId, "Clear")).rejects.toThrow("bad-origin");
    expect(mocks.visitor).not.toHaveBeenCalled();
    mocks.rpc.mockImplementation(async (name: string) => name === "reserve_name_screening"
      ? { data: "reserved", error: null }
      : { error: { code: "PT404", message: "question_not_in_room" } });
    await expect(answerWordCloud("ABC123", surveyId, "Clear")).rejects.toThrow("not-found");
  });
  it("uses only the returned visitor identity and the separate answer budget, then returns the public read", async () => {
    // Even a misbehaving RPC cannot become a private-count response: the
    // second public read, not the write result, decides the returned shape.
    mocks.rpc.mockResolvedValue({ data: { respondents: 123, options: [{ count: 123 }] }, error: null });
    mocks.view.mockResolvedValue({ surveys: [choiceSurvey] });
    expect(await answerSurvey("ABC123", surveyId, [optionId])).toEqual({ ok: true, survey: choiceSurvey });
    expect(mocks.visitor).toHaveBeenCalledWith(roomId, "ABC123", undefined);
    expect(mocks.current).not.toHaveBeenCalled();
    expect(mocks.limit).toHaveBeenCalledWith(workspace.id, "returned-token", "answer", 30);
    expect(mocks.rpc).toHaveBeenCalledWith("answer_survey", { p_survey_id: surveyId, p_participant_id: "participant-a", p_option_ids: [optionId] });
    expect(mocks.view).toHaveBeenCalledExactlyOnceWith("ABC123");
  });

  it("returns null when the room snapshot no longer contains the answered survey", async () => {
    mocks.view.mockResolvedValue(null);
    expect(await answerSurvey("ABC123", surveyId, [optionId])).toEqual({ ok: true, survey: null });
    expect(mocks.view).toHaveBeenCalledExactlyOnceWith("ABC123");
  });

  it.each(["prepared", "closed"])("refuses a %s room before visitor admission", async status => {
    mocks.resolve.mockResolvedValue({ room: { ...room, status }, workspace });
    expect(await answerSurvey("ABC123", surveyId, [optionId])).toHaveProperty("error");
    expect(mocks.visitor).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("returns a structured retry delay without attempting an answer", async () => {
    mocks.limit.mockResolvedValue({ error: "Wait", retryAfter: 9 });
    expect(await answerSurvey("ABC123", surveyId, [optionId])).toEqual({ error: "Wait", retryAfter: 9 });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each([["survey_not_live", "This survey has closed."], ["already_answered", "You already answered this one."]])("maps %s to the exact audience refusal", async (message, expected) => {
    mocks.rpc.mockResolvedValue({ error: { code: "P0001", message } });
    expect(await answerSurvey("ABC123", surveyId, [optionId])).toEqual({ error: expected });
  });
});
