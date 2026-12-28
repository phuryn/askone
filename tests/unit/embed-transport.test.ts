import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ origin: vi.fn(), ask: vi.fn(), vote: vi.fn(), answer: vi.fn(), prepare: vi.fn(), state: vi.fn(), waiting: vi.fn() }));
vi.mock("@/lib/request", () => ({ assertSameOrigin: mocks.origin }));
vi.mock("@/lib/visitor", () => ({ prepareVisitor: mocks.prepare }));
vi.mock("@/lib/rooms", () => ({ audienceRoomView: mocks.state, participantWaitingState: mocks.waiting }));
vi.mock("@/app/actions", () => ({ askQuestion: mocks.ask, setVote: mocks.vote, setDisplayName: vi.fn(), answerSurvey: mocks.answer, answerWordCloud: mocks.answer }));
import { GET, POST } from "@/app/embed/r/[code]/participate/route";
import { GET as publicGet, POST as publicPost } from "@/app/r/[code]/participate/route";
import { prepareEmbedParticipation, prepareParticipation, askQuestion, readParticipantWaiting } from "@/lib/participant-call";
import { UNREACHABLE } from "@/lib/action-call";
const id = "00000000-0000-4000-8000-000000000001";
const feed = { sort: "top", cursor: null, view: "audience" } as const;
const post = (body: unknown, code = "ABC123") => POST(new Request(`https://askone.org/embed/r/${code}/participate`, { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ code }) });
beforeEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); mocks.origin.mockResolvedValue(undefined); mocks.ask.mockResolvedValue({ ok: true }); });

describe("shared embed transport", () => {
  it("is the public handler, with the same bounded body and no caller-supplied identity", async () => {
    expect(POST).toBe(publicPost);
    const result = await post({ action: "ask", text: "<script>plain text</script>", requestId: id, participantId: "forged", workspaceId: "foreign" });
    expect(result.status).toBe(200);
    expect(mocks.ask).toHaveBeenCalledWith("ABC123", "<script>plain text</script>", id, undefined);
    expect((await post({ action: "ask", text: "x".repeat(301), requestId: id })).status).toBe(400);
    expect((await post({ text: "x".repeat(4097) })).status).toBe(413);
    expect((await post({}, "../rooms")).status).toBe(404);
  });
  it("polls moderation and limited votes on the embed cookie's path and keeps the response private", async () => {
    const state = { readAt: 1, questions: [], banExpiresAt: null, nameBlockedUntil: null, voted: ["one"], openVoteCount: 1 };
    mocks.waiting.mockResolvedValue(state);
    const response = await GET(new Request("https://askone.org/embed/r/ABC123/participate?waiting=1&participantId=foreign"),
      { params: Promise.resolve({ code: "ABC123" }) });
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Set-Cookie")).toBeNull();
    expect(mocks.waiting).toHaveBeenCalledExactlyOnceWith("ABC123");
    expect(mocks.state).not.toHaveBeenCalled();
    expect(mocks.prepare).not.toHaveBeenCalled();
    const fetch = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetch);
    expect(await readParticipantWaiting("ABC123", true, new AbortController().signal)).toEqual(state);
    expect(fetch).toHaveBeenCalledExactlyOnceWith("/embed/r/ABC123/participate?waiting=1",
      expect.objectContaining({ credentials: "same-origin" }));
  });
  it("distinguishes refusals from HTTP and network failures with an unknown write outcome", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("Too many", { status: 429 }))
      .mockResolvedValueOnce(Response.json({ error: "Refused" }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ error: "Internal failure" }, { status: 503 }))
      .mockRejectedValueOnce(new Error("network lost")));
    const write = () => askQuestion("ABC123", "Question", id, feed, false);
    await expect(write()).resolves.toEqual({ error: UNREACHABLE });
    await expect(write()).resolves.toEqual({ error: "Refused" });
    await expect(write()).rejects.toThrow("unconfirmed");
    await expect(write()).rejects.toThrow("network lost");
  });
  it("checks Origin before dispatch and propagates 429 without relaxing identity", async () => {
    mocks.origin.mockRejectedValueOnce(new Error("origin"));
    expect((await post({})).status).toBe(403);
    mocks.ask.mockResolvedValue({ error: "Wait", retryAfter: 8 });
    const response = await post({ action: "ask", text: "Question", requestId: id });
    expect(response.status).toBe(429); expect(response.headers.get("Retry-After")).toBe("8");
  });
  it("bootstraps and checks separate requests and keeps mutation fetches on the iframe's origin", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ ok: true })).mockResolvedValueOnce(Response.json({ ready: false }));
    vi.stubGlobal("fetch", fetch);
    expect(await prepareEmbedParticipation()).toBe(false);
    expect(fetch.mock.calls.map(call => call[0])).toEqual(["/embed/visitor", "/embed/visitor?check=1"]);
    fetch.mockResolvedValueOnce(Response.json({ ok: true }));
    await askQuestion("ABC123", "Question", id, feed, true);
    expect(fetch).toHaveBeenLastCalledWith("/embed/r/ABC123/participate", expect.objectContaining({ credentials: "same-origin", method: "POST" }));
    fetch.mockResolvedValueOnce(Response.json({ ok: true }));
    await askQuestion("ABC123", "Question", id, feed, false);
    expect(fetch).toHaveBeenLastCalledWith("/r/ABC123/participate", expect.anything());
  });
  it("reads only the caller's room state on the embed route and never prepares or writes", async () => {
    const state = { waitingOnModeration: 1 };
    mocks.state.mockResolvedValue(state);
    expect(GET).toBe(publicGet);
    const response = await GET(new Request("https://askone.org/embed/r/ABC123/participate?sort=top&participantId=foreign"),
      { params: Promise.resolve({ code: "ABC123" }) });
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Netlify-CDN-Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: true, state });
    expect(mocks.state).toHaveBeenCalledExactlyOnceWith("ABC123", { sort: "top", cursor: null }, "audience");
    for (const action of [mocks.prepare, mocks.ask, mocks.vote, mocks.answer]) expect(action).not.toHaveBeenCalled();
  });
  it("carries the banned screen state on a refused write", async () => {
    const state = { banned: true, banExpiresAt: "2026-12-14T00:00:00Z", questions: [] };
    mocks.vote.mockResolvedValue({ error: "Participation paused" });
    mocks.state.mockResolvedValue(state);
    const response = await post({ action: "vote", questionId: id, voted: true, feed });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Participation paused", state });
  });
  it("bootstraps the web room's cookie on its own route, admitting nobody and running no action", async () => {
    const response = await publicPost(new Request("https://askone.org/r/ABC123/participate", { method: "POST",
      body: JSON.stringify({ action: "prepare", participantId: "forged" }) }), { params: Promise.resolve({ code: "ABC123" }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(mocks.prepare).toHaveBeenCalledOnce();
    for (const action of [mocks.ask, mocks.vote, mocks.answer]) expect(action).not.toHaveBeenCalled();
    // Origin is still the first thing checked.
    mocks.origin.mockRejectedValueOnce(new Error("origin"));
    expect((await post({ action: "prepare" })).status).toBe(403);
    expect(mocks.prepare).toHaveBeenCalledOnce();
  });
  it("the web bootstrap is a fetch to the room's participate route, never a Server Action", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetch);
    expect(await prepareParticipation("ABC123")).toBe(true);
    expect(fetch).toHaveBeenCalledWith("/r/ABC123/participate", expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "prepare" }) }));
    fetch.mockResolvedValueOnce(Response.json({ error: "Origin refused." }, { status: 403 }));
    await expect(prepareParticipation("ABC123")).rejects.toThrow("Origin refused.");
  });
  it("ignores an older client's offer request and returns only the bootstrap receipt", async () => {
    const action = { action: "prepare", includeOffer: true, offer: "plugins" };
    const response = await publicPost(new Request("https://askone.org/r/ABC123/participate", {
      method: "POST", body: JSON.stringify(action),
    }), { params: Promise.resolve({ code: "ABC123" }) });
    expect(await response.json()).toEqual({ ok: true });
    expect(mocks.prepare).toHaveBeenCalledExactlyOnceWith();
    expect(mocks.ask).not.toHaveBeenCalled();
  });
});
