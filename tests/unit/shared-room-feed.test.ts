import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), visitor: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/session", () => ({}));
vi.mock("@/lib/visitor", () => ({ visitorTokenHash: mocks.visitor }));

import { GET } from "@/app/api/room-feed/[code]/route";
import { GET as GET_WALL } from "@/app/api/room-feed/[code]/wall/route";
import { mapSharedRoomFeed, participantWaitingState } from "@/lib/rooms";
import { mergeRoomFeed, mergeWaitingState, ROOM_FEED_READ_AT, wallFromFeed, type AudienceRoomView } from "@/lib/room-feed";
import { roomFeedPath, roomFeedRedirect } from "@/lib/room-feed-path";
import { questionPinLabel } from "@/lib/question-order";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const room = { code: "ABC123", name: "Shared room", status: "open", cap: 100, here: 3, questionCount: 2, moderated: true,
  opened_at: "2026-12-13T10:00:00Z", closed_at: null, starts_at: null, starts_tz: null, branded: false };
const at = Date.parse("2026-12-13T10:04:00Z");
function row(n: number, status: string, count = 2) {
  return { id: id(n), body: `Question ${n}`, status, vote_count: count, answer_body: null, answered_at: null, pinned: false,
    display_name: "Public name", created_at: "2026-12-13T10:00:00Z",
    cursor: { bucket: status === "pending" ? 0 : 1, pin: 1, score: -count, time: "1797156000", id: id(n) },
    moderation_source: "ai", model: "model-canary", probability: 0.99, mine: true, voted: true, participant_id: "PRIVATE-ROW" };
}
const options = [{ id: id(101), label: "First", position: 1, count: 2 }, { id: id(102), label: "Second", position: 2, count: 0 }];
const revealed = { id: id(111), question: "Revealed quiz", kind: "choice", mode: "single", status: "live", resultsPublic: true,
  options, respondents: 2, correctOptionId: id(101), mine: [id(102)], rawAnswers: [id(102)] };
const privateChoice = { ...revealed, id: id(112), resultsPublic: false };
const rating = { id: id(113), question: "Revealed scale", kind: "rating", mode: "single", status: "live", resultsPublic: true,
  ratingMinLabel: null, ratingMaxLabel: null, average: 5, respondents: 2,
  options: Array.from({ length: 5 }, (_, i) => ({ id: id(150 + i), label: String(i + 1), position: i + 1, score: i + 1, count: i === 4 ? 2 : 0 })),
};
const cloud = { id: id(114), question: "Cloud prompt", kind: "word_cloud", mode: null, status: "live", resultsPublic: true,
  words: [{ word: "Approved word", count: 1, participantId: id(201) }], respondents: 1, answered: true,
  submissions: [{ text: "Hidden word canary", status: "hidden", participantId: id(202) }] };
const privateCloud = { ...cloud, id: id(115), resultsPublic: false };
const source = {
  room: { ...room, id: "INTERNAL-ROOM", workspaceId: "INTERNAL-WORKSPACE", description: "PRIVATE-NOTES" },
  readAt: at, answeredCount: 1, openVoteCount: 7, waitingOnModeration: 2, visitorName: "PRIVATE-VISITOR", hasVisitorCookie: true,
  banned: true, bannedUntil: "BAN-CANARY", nameBlockedUntil: "NAME-BLOCK-CANARY",
  feeds: { "active:top": [row(1, "approved"), row(2, "pending"), row(3, "hidden"), { ...row(4, "hidden"), moderation_source: "person" }],
    "answered:top": [row(5, "answered")] },
  surveys: [revealed, privateChoice, rating, cloud, privateCloud, { ...revealed, id: id(116), status: "closed", resultsPublic: false }],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("DEMO_ROOM_CODE", "ABC123");
  mocks.rpc.mockResolvedValue({ data: source, error: null });
});

describe("the shared allowlist", () => {
  const { feed } = mapSharedRoomFeed(source);
  const body = JSON.stringify(feed);
  it.each([
    ["visitor vote count", "openVoteCount"],
    ["pending question", "Question 2"], ["AI-hidden question", "Question 3"], ["human-hidden question", "Question 4"],
    ["moderation source", "moderationSource"], ["moderation model", "model-canary"], ["moderation probability", "probability"],
    ["participant row ID", "PRIVATE-ROW"], ["question ownership", '"mine"'], ["vote receipt", '"voted"'],
    ["visitor name", "PRIVATE-VISITOR"], ["cookie readiness", "hasVisitorCookie"], ["ban", "BAN-CANARY"],
    ["name block", "NAME-BLOCK-CANARY"], ["waiting count", "waitingOnModeration"], ["survey answer rows", "rawAnswers"],
    ["private word receipt", '"answered":true'], ["hidden cloud word", "Hidden word canary"],
    ["workspace ID", "INTERNAL-WORKSPACE"], ["room ID", "INTERNAL-ROOM"], ["host notes", "PRIVATE-NOTES"],
  ])("excludes %s", (_kind, canary) => expect(body).not.toContain(canary));

  it("includes public questions and only the permitted survey disclosures", () => {
    expect(feed.feeds["active:top"]?.map(item => item.question.id)).toEqual([id(1)]);
    expect(feed.feeds["answered:top"]?.map(item => item.question.id)).toEqual([id(5)]);
    expect(feed.surveys.map(item => item.id)).toEqual([id(111), id(112), id(113), id(114), id(115)]);
    expect(feed.surveys[0]).toMatchObject({ disclosure: { state: "visible", aggregate: { respondents: 2, options } } });
    expect(feed.surveys[0]).not.toHaveProperty("answerKey");
    expect(feed.surveys[0]).not.toHaveProperty("correctOptionId");
    expect(feed.surveys[1]).toMatchObject({ disclosure: { state: "private" },
      options: options.map(({ id, label, position }) => ({ id, label, position })) });
    expect(feed.surveys[1].disclosure).not.toHaveProperty("aggregate");
    expect(feed.surveys[1]).not.toHaveProperty("options.0.count");
    expect(feed.surveys[2]).toMatchObject({ disclosure: { state: "visible", aggregate: { average: 5 } } });
    expect(feed.surveys[3].disclosure).toEqual({ state: "visible", aggregate: { respondents: 1, words: [{ word: "Approved word", count: 1 }] } });
    expect(feed.surveys[4].disclosure).toEqual({ state: "private" });
    const closed = mapSharedRoomFeed({ ...source, surveys: [{ ...revealed, status: "closed" }] }).feed.surveys[0];
    expect(closed).toMatchObject({ answerKey: { correctOptionId: id(101) } });
  });
});

const url = `https://askone.test${roomFeedPath("abc123")}`;
const get = (href = url, headers?: HeadersInit, code = "ABC123") => GET(new Request(href, { headers }), { params: Promise.resolve({ code }) });

describe("the shared HTTP route", () => {
  it("reads a canonical room once, shares its body across visitors, and never resets the demo", async () => {
    const guest = await get();
    const signedIn = await get(url, { Cookie: "askone_visitor=opaque; session=opaque", Authorization: "opaque", "Accept-Language": "pl" });
    expect(guest.status).toBe(200);
    expect(guest.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
    expect(guest.headers.get("Netlify-CDN-Cache-Control")).toBe("public, s-maxage=10, durable");
    expect(guest.headers.get("Netlify-Vary")).toBe("query=_rsc|__nextDataReq");
    expect(guest.headers.get("Vary")).toBeNull();
    expect(guest.headers.has("Set-Cookie")).toBe(false);
    expect(signedIn.headers.has("Set-Cookie")).toBe(false);
    expect(await signedIn.text()).toBe(await guest.text());
    expect(mocks.visitor).not.toHaveBeenCalled();
    expect(mocks.rpc.mock.calls).toEqual([["shared_room_feed", { p_code: "ABC123" }], ["shared_room_feed", { p_code: "ABC123" }]]);
  });

  it.each(["?x=1", "?x=2", "?_rsc=random&__nextDataReq=other", "?sort=recent&view=answered&cursor=1", "?x=1&x=3"])(
    "redirects %s to the one queryless path before reading", async suffix => {
      const request = new Request(url + suffix);
      const edge = roomFeedRedirect(new URL(request.url));
      expect(edge?.status).toBe(308);
      expect(edge?.headers.get("Location")).toBe("/api/room-feed/ABC123");
      expect((await get(request.url)).headers.get("Location")).toBe(edge?.headers.get("Location"));
      expect(mocks.rpc).not.toHaveBeenCalled();
    },
  );
  it("keeps a single path for case and percent-encoded aliases", () => {
    expect(roomFeedRedirect(new URL(url))).toBeUndefined();
    for (const alias of ["abc123", "%41BC123", "ABC123/"]) {
      expect(roomFeedRedirect(new URL(`https://askone.test/api/room-feed/${alias}`))?.headers.get("Location")).toBe(roomFeedPath("ABC123"));
    }
  });
  it("serves the same public representation uncached for walls, even with a matching ETag", async () => {
    const cached = await get();
    const wallUrl = `https://askone.test${roomFeedPath("ABC123", "wall")}`;
    const readWall = (href: string) => GET_WALL(new Request(href, { headers: {
      Cookie: "askone_visitor=opaque", "If-None-Match": cached.headers.get("ETag")!,
    } }), { params: Promise.resolve({ code: "ABC123" }) });
    const wall = await readWall(wallUrl);
    expect(wall.status).toBe(200);
    expect(wall.headers.get("Cache-Control")).toBe("no-store");
    expect(wall.headers.get("Netlify-CDN-Cache-Control")).toBe("no-store");
    expect(wall.headers.has("Set-Cookie")).toBe(false);
    expect(await wall.text()).toBe(await cached.text());
    const redirect = await readWall(wallUrl + "?x=1");
    expect(redirect.status).toBe(308);
    expect(redirect.headers.get("Location")).toBe(roomFeedPath("ABC123", "wall"));
    expect(mocks.visitor).not.toHaveBeenCalled();
    expect(mocks.rpc.mock.calls).toEqual([["shared_room_feed", { p_code: "ABC123" }], ["shared_room_feed", { p_code: "ABC123" }]]);
  });
  it("uses the same validator across identical reads and serves a bodyless 304", async () => {
    const first = await get();
    const etag = first.headers.get("ETag")!;
    mocks.rpc.mockResolvedValueOnce({ data: { ...source, readAt: at + 100 }, error: null });
    const conditional = await get(url, { "If-None-Match": `"old", ${etag.slice(2)}` });
    expect(conditional.status).toBe(304);
    expect(conditional.headers.get("ETag")).toBe(etag);
    expect(conditional.headers.get(ROOM_FEED_READ_AT)).toBe(String(at + 100));
    expect(await conditional.text()).toBe("");
    mocks.rpc.mockResolvedValueOnce({ data: { ...source, room: { ...room, name: "Changed name" } }, error: null });
    const changed = await get(url, { "If-None-Match": etag });
    expect(changed.status).toBe(200);
    expect(changed.headers.get("ETag")).not.toBe(etag);
  });
  it("carries raw question timestamps across an age boundary without changing the validator", async () => {
    const marked = "2026-12-13T10:03:30Z";
    const snapshot = {
      ...source,
      room: { ...source.room, status: "closed", closed_at: "2026-12-13T10:03:50Z" },
      feeds: { "answered:top": [{ ...row(5, "answered"), answered_at: "2026-12-13T10:02:00Z", marked_answered_at: marked }] },
    };
    mocks.rpc.mockResolvedValueOnce({ data: snapshot, error: null });
    const first = await get();
    expect(await first.json()).toMatchObject({ feeds: { "answered:top": [{
      question: { createdAt: "2026-12-13T10:00:00Z", answeredAt: marked },
    }] } });
    mocks.rpc.mockResolvedValueOnce({ data: { ...snapshot, readAt: at + 60_000 }, error: null });
    const next = await get(url, { "If-None-Match": first.headers.get("ETag")! });
    expect(next.status).toBe(304);
    expect(await next.text()).toBe("");
  });
  it("does not cache missing rooms or database failures", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValueOnce({ data: null, error: new Error("offline") });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      for (const status of [404, 503]) {
        const response = await get();
        expect(response.status).toBe(status);
        expect(response.headers.get("Netlify-CDN-Cache-Control")).toBe("no-store");
      }
    } finally { logged.mockRestore(); }
  });
});

it("the waiting read uses the verified cookie, and an absent cookie runs no RPC", async () => {
  mocks.visitor.mockResolvedValueOnce(null).mockResolvedValueOnce("verified-hash");
  expect(await participantWaitingState("ABC123")).toBeNull();
  expect(mocks.rpc).not.toHaveBeenCalled();
  const state = { readAt: at, banExpiresAt: null, nameBlockedUntil: null, questions: [{ id: id(2), status: "pending" }] };
  mocks.rpc.mockResolvedValueOnce({ data: state, error: null });
  expect(await participantWaitingState("ABC123")).toEqual(state);
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("participant_waiting_state", { p_code: "ABC123", p_token_hash: "verified-hash" });
});

describe("merging a shared poll with a private receipt", () => {
  const read = mapSharedRoomFeed(source);
  const publicQuestion = read.feed.feeds["active:top"]![0];
  const waiting = { ...wallFromFeed(read.feed).questions[0], id: id(2), mine: true, voted: true, status: "pending" as const };
  const durable = { ...publicQuestion.question, mine: false, voted: true, participantId: null, votes: 3 };
  const current: AudienceRoomView = {
    ...wallFromFeed(read.feed), readAt: at + 200, nextCursor: null, questions: [waiting, durable], answeredCount: 1,
    visitorName: "My name", hasVisitorCookie: true, banned: false, banExpiresAt: null, nameBlockedUntil: null,
    waitingOnModeration: 1, mine: [id(2)], voted: [id(1), id(2)], openVoteCount: 2, choices: { [id(111)]: [id(101)] }, clouds: [id(114)],
    ownWaiting: [{ question: waiting, cursor: row(2, "pending").cursor }],
  };
  const top = { sort: "top", cursor: null } as const;
  const state = { readAt: at + 400, banExpiresAt: null, nameBlockedUntil: null };
  it("publishes only the clock and expired tally, accounts for cache age and discards old receipts", () => {
    const timer = { questionId: id(1), roundId: id(50), endsAt: at + 250, state: "expired", keepGoing: 6, moveOn: 2 };
    const timerVote = { roundId: timer.roundId, keepGoing: true };
    const shared = mapSharedRoomFeed({ ...source, readAt: at + 300, timerVote,
      timer: { ...timer, votes: [timerVote], participantId: id(51), startedMinutes: 5 } });
    expect(shared.feed.timer).toEqual(timer);
    expect(shared.feed).not.toHaveProperty("timerVote");
    const voted = mergeRoomFeed({ ...current, timerVote }, shared, top, "audience");
    expect(voted.timerVote).toEqual(timerVote);
    const restarted = mapSharedRoomFeed({ ...source, readAt: at + 400,
      timer: { ...timer, roundId: id(52), endsAt: at + 180400, state: "running" } });
    const next = mergeRoomFeed(voted, { ...restarted, ageMs: 2000 }, top, "audience");
    expect(next.timerVote).toBeNull();
    expect(next.timer).toEqual({ questionId: id(1), roundId: id(52), endsAt: at + 180400, state: "running", readAt: at + 2400 });
  });
  it("keeps the count private across shared updates and refreshes votes even beyond the current page", () => {
    const shared = mapSharedRoomFeed({ ...source, room: { ...source.room, code: "ABC456", voteLimit: 3 }, readAt: at + 300 });
    const latest = mergeRoomFeed({ ...current, room: { ...current.room, code: "ABC456" } }, shared, top, "audience");
    expect(latest.room.voteLimit).toBe(3);
    expect(latest.openVoteCount).toBe(2);
    const fresh = mergeWaitingState(latest, { ...state, questions: [], voted: [id(80)], openVoteCount: 1 }, "top");
    expect(fresh.openVoteCount).toBe(1);
    expect(fresh.questions.find(q => q.id === id(1))?.voted).toBe(false);
    expect(mergeWaitingState(fresh, { ...state, questions: [], voted: [], openVoteCount: 0 }, "top")).toBe(fresh);
  });
  it("uses the same room-wide pin for Top, Recent, a cursor page and the wall", () => {
    const first = { ...row(31, "approved", 12), pinned: true };
    const second = { ...row(32, "approved", 2), pinned: true };
    const latest = mapSharedRoomFeed({ ...source, readAt: at + 500,
      feeds: { "active:top": [first, second], "active:recent": [second] },
    });
    const wall = wallFromFeed(latest.feed);
    const onLaterPage = { ...current, questions: [wall.questions[1]] };
    const views = [
      wall,
      mergeRoomFeed(current, latest, top, "audience"),
      mergeRoomFeed(current, latest, { ...top, sort: "recent" }, "audience"),
      mergeRoomFeed(onLaterPage, latest, { ...top, cursor: "second-page" }, "audience"),
    ];
    for (const view of views) {
      expect(view.upNextId).toBe(first.id);
      expect(questionPinLabel(view.questions.find(q => q.id === second.id)!, view.upNextId, true)).toBe("Pinned");
    }
    expect(questionPinLabel(wall.questions[0], wall.upNextId, true)).toBe("Up next");
    expect(questionPinLabel(wall.questions[0], wall.upNextId, false)).toBe("Pinned");
    expect(questionPinLabel({ ...wall.questions[0], status: "answered" }, wall.upNextId, true)).toBeNull();
  });
  it("updates approval, rejection and pending count from statuses alone", () => {
    const approved = mergeWaitingState(current, { ...state, questions: [{ id: id(2), status: "approved" }] }, "top");
    expect(approved.waitingOnModeration).toBe(0);
    expect(approved.questions[0]).toMatchObject({ id: id(2), status: "approved", mine: true, voted: true });
    expect(approved.surveys).toBe(current.surveys);
    expect(mergeRoomFeed(approved, { ...read, readAt: at + 300 }, top, "audience").questions)
      .toContainEqual(approved.questions[0]);
    expect(mergeRoomFeed(approved, { ...read, readAt: at + 500 }, top, "audience").questions)
      .not.toContainEqual(approved.questions[0]);
    const rejected = mergeWaitingState(current, { ...state, questions: [{ id: id(2), status: "hidden" }] }, "top");
    expect(rejected.questions[0]).toMatchObject({ id: id(2), status: "hidden", moderationSource: "ai" });
    expect(mergeWaitingState(current, { ...state, questions: [] }, "top").questions).toEqual([durable]);
    expect(mergeWaitingState(current, { ...state, questions: null }, "top").waitingOnModeration).toBe(0);
  });
  it("applies sanctions from the light read and ignores an older state", () => {
    expect(mergeWaitingState(current, { ...state, readAt: at + 100, questions: [] }, "top")).toBe(current);
    const expiry = "2026-12-14T00:00:00Z";
    expect(mergeWaitingState(current, { ...state, banExpiresAt: expiry, questions: [] }, "top"))
      .toMatchObject({ banned: true, banExpiresAt: expiry, waitingOnModeration: 0 });
    expect(mergeWaitingState(current, { ...state, nameBlockedUntil: expiry, questions: [{ id: id(2), status: "pending" }] }, "top"))
      .toMatchObject({ nameBlockedUntil: expiry, visitorName: null, waitingOnModeration: 1 });
  });
  it("applies room and survey changes to a cursor page while preserving its own question rows", () => {
    const closed = { ...read, readAt: at + 300, feed: {
      ...read.feed, answeredCount: 6, surveys: [], room: { ...read.feed.room, status: "closed" as const },
    } };
    const merged = mergeRoomFeed({ ...current, surveys: wallFromFeed(read.feed).surveys },
      closed, { ...top, cursor: "second-page" }, "audience");
    expect(merged.room.status).toBe("closed");
    expect(merged.answeredCount).toBe(6);
    expect(merged.surveys).toEqual([]);
    expect(merged.questions).toBe(current.questions);
  });
  it("ignores an older count, missing question and older survey results as one stale snapshot", () => {
    const stale = { ...read, feed: { ...read.feed, feeds: {}, surveys: [] } };
    expect(mergeRoomFeed(current, stale, top, "audience")).toBe(current);
    expect(mergeRoomFeed(current, read, top, "audience").questions).toEqual([waiting, durable]);
  });
  it("keeps its own waiting row, vote, name, choice and cloud receipt on a newer copy", () => {
    const merged = mergeRoomFeed(current, { ...read, readAt: at + 300 }, top, "audience");
    expect(merged.questions).toEqual([waiting, { ...durable, votes: 2 }]);
    expect(merged.visitorName).toBe("My name");
    expect(merged.surveys[0]).toMatchObject({ mine: [id(101)], disclosure: { state: "visible", aggregate: { respondents: 2 } } });
    expect(merged.surveys[3]).toMatchObject({ answered: true });
    const withoutAnswer = mergeRoomFeed({ ...current, choices: {} }, { ...read, readAt: at + 300 }, top, "audience");
    expect(withoutAnswer.surveys[0].disclosure).toEqual({ state: "withheld" });
    expect(wallFromFeed(read.feed).surveys[0].disclosure).toEqual({ state: "withheld" });
  });
  it("preserves each view and sort and uses the new rank cursor with private rows accounted for", () => {
    const active = Array.from({ length: 51 }, (_, i) => row(300 + i, "approved"));
    const latest = mapSharedRoomFeed({ ...source, readAt: at + 500,
      feeds: { ...source.feeds, "active:top": active, "active:recent": [row(9, "approved")], "answered:recent": [row(10, "answered")] } });
    const ranked = mergeRoomFeed(current, latest, top, "audience");
    expect(ranked.questions).toHaveLength(50);
    expect(ranked.questions[0].id).toBe(id(2));
    expect(JSON.parse(ranked.nextCursor!)).toMatchObject({ id: id(348), ranked: 49, view: "audience" });
    for (const [view, sort, last] of [["audience", "recent", 9], ["answered", "recent", 10], ["answered", "top", 5]] as const) {
      expect(mergeRoomFeed(current, latest, { ...top, sort }, view).questions.at(-1)?.id).toBe(id(last));
    }
  });
});
