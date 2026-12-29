import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { Tables } from "@/lib/database.types";

// Real room mappers and workspace authorization; database, verified session and
// visitor cookie adapters are mocked. These are not Postgres integration tests.
const mocks = vi.hoisted(() => ({
  from: vi.fn(), rpc: vi.fn(), earlier: vi.fn(), caller: vi.fn(), entitlements: vi.fn(), token: vi.fn(),
  invoiceUrl: "mock", follows: "off", clerk: vi.fn(),
}));
vi.mock("server-only", () => ({}));
// This suite supplies the verified session and never contacts Clerk.
vi.mock("@clerk/nextjs/server", () => ({ clerkClient: mocks.clerk }));
vi.mock("@/lib/db", () => ({ db: () => ({ from: mocks.from,
  rpc: (name: string, args: unknown) => name === "earlier_question_page" ? mocks.earlier(args) : mocks.rpc(name, args),
}) }));
vi.mock("@/lib/env", () => ({ env: () => ({ INVOICE_SERVICE_URL: mocks.invoiceUrl, ANSWER_FOLLOWS: mocks.follows, ANSWER_MAIL_TEST_ENABLED: "1" }) }));
vi.mock("@/lib/session", () => ({ currentCaller: mocks.caller, currentEntitlements: mocks.entitlements }));
vi.mock("@/lib/visitor", () => ({ visitorTokenHash: mocks.token }));

import { audienceRoomPage, currentWorkspace, hostRoomView, openDueRoomsForList, openScheduledRoom, presenterSnapshot, projectorView, roomView } from "@/lib/rooms";
import { FREE, PREMIUM } from "@/lib/plan";
import { recordedBilling } from "../support/clerk-billing";
import { PERMISSIONS_BY_ROLE } from "@/lib/authz";
import { feedOptions } from "@/lib/feed";

const now = new Date("2026-09-16T13:30:00Z");
const workspace = { id: "workspace-a", kind: "organization", clerk_org_id: "org-a" };
const emptyReport = {
  participants: 0, engaged: 0, engagedPercent: null, upvotes: 0, askers: 0, votingNow: 0,
  questions: { approved: 0, answered: 0, waiting: 0, hidden: 0 }, surveys: [],
};
type TestRoomRow = Tables<"rooms">;

function roomRow(overrides: Partial<TestRoomRow> = {}): TestRoomRow {
  return {
    id: "room-a", code: "ABC123", name: "Workshop", description: "HOST-NOTE-CANARY",
    vote_limit: null, question_minutes: null,
    duplicated_from: null, branding_enabled: false, answers_by_email: false, status: "open", participant_cap: 100,
    moderation: "manual", ai_question_allowance: null, ai_review_batch: null, ai_review_until: null, api_creation_payload: null, moderated: true,
    opened_at: "2026-09-16T13:28:30Z", closed_at: null, purge_after: null,
    created_at: "2026-09-15T10:00:00Z", starts_at: null, starts_tz: null,
    current_session_id: null, prepare_creation_start: null, session_time_zone: null, schedule_anchor: null, schedule_open_blocked: false,
    schedule_repeat: "none", schedule_auto_open: false, schedule_carry_over: false,
    workspace_id: workspace.id, request_id: "REQUEST-ID-CANARY", ...overrides,
  };
}

function readQuery(data: unknown, count?: number) {
  const result = { data, error: null, count };
  return {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue(result), single: vi.fn().mockResolvedValue(result),
    in: vi.fn().mockResolvedValue(result),
    then: (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject),
  };
}

function consolePage(questions: unknown[] = []) {
  return { snapshot: "5:6:", questions, rejected: [], rejectedCount: 0 };
}

function mockHostRoom(row: TestRoomRow, follows?: ReturnType<typeof readQuery>) {
  // The room arrives with its workspace embedded: one request, not two.
  const rooms = readQuery({ ...row, workspace });
  const workspaces = readQuery(workspace);
  const closeEmails = readQuery(null);
  const stats = readQuery([{ room_id: row.id, here_now: 0, session_joined_total: 0, session_question_count: 0, session_waiting_count: 0, session_answered_count: 0 }]);
  const questions = readQuery(null, 0);
  mocks.from.mockImplementation((table: string) => {
    if (table === "email_waiting_questions" && follows) return follows;
    if (table === "rooms") return rooms;
    if (table === "workspaces") return workspaces;
    if (table === "room_stats") return stats;
    if (table === "questions") return questions;
    if (table === "close_emails") return closeEmails;
    throw new Error(`Unexpected table: ${table}`);
  });
  return { rooms, workspaces, stats, closeEmails };
}

function snapshot(row: TestRoomRow) {
  return {
    room: {
      code: row.code, name: row.name, status: row.status, cap: row.participant_cap,
      moderated: row.moderated, opened_at: row.opened_at, closed_at: row.closed_at,
      starts_at: row.starts_at, starts_tz: row.starts_tz, here: 2, questionCount: 1,
    },
    questions: [{
      id: "question-a", body: "An audience question", status: "pending", pinned: false,
      vote_count: 1, created_at: "2026-09-16T13:29:00Z", display_name: "Visitor",
      mine: true, voted: true, participant_id: "PARTICIPANT-ID-CANARY", cursor: {},
    }],
    visitorName: "VISITOR-NAME-CANARY", banned: true, bannedUntil: "2026-09-17T13:30:00Z",
    nameBlockedUntil: null, waitingOnModeration: 1,
    answeredCount: 1,
    survey: null,
    surveys: [],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.invoiceUrl = "mock";
  mocks.follows = "off";
  vi.useFakeTimers();
  vi.setSystemTime(now);
  mocks.caller.mockResolvedValue({ userId: "user-a", orgId: "org-a", orgRole: "org:admin" });
  mocks.entitlements.mockResolvedValue(FREE);
  mocks.token.mockResolvedValue("returned-cookie-hash");
  mocks.earlier.mockResolvedValue({ data: { count: 0, questions: [] }, error: null });
  mocks.rpc.mockImplementation((name: string) => Promise.resolve({
    data: name === "room_session_report" ? emptyReport : name === "room_surveys" ? { surveys: [] }
      : name === "prepare_answer_send" ? { answers: 0, people: 0, markOnly: 0 }
      : name === "console_question_page" ? consolePage() : [], error: null,
  }));
});
afterEach(() => vi.useRealTimers());

describe("browser room follow checks", () => {
  it.each([
    ["off", true, false, "off"],
    ["off", true, true, "stop"],
    ["on", false, false, "off"],
    ["on", false, true, "stop"],
    ["on", true, false, "check"],
  ] as const)("global %s, room %s, following %s gives %s", async (global, setting, following, mode) => {
    mocks.follows = global;
    const row = roomRow();
    const details = readQuery({ answers_by_email: setting, workspace, demo: null, pin: [{ id: "pinned" }],
      visitor: [{ ask: [{ id: "hidden-question" }], answer_follows: following ? [{ room_id: row.id }] : [] }] });
    mocks.from.mockReturnValue(details);
    mocks.rpc.mockResolvedValueOnce({ data: { ...snapshot(row), banned: false, readAt: now.getTime(), mine: [], upNextId: "pinned" } });
    const page = await audienceRoomPage("abc123", feedOptions({}), "audience");
    expect(page).toMatchObject({ follow: mode, feed: { upNextId: "pinned" } });
    expect(page?.feed).not.toHaveProperty("follow");
    expect(details.eq).toHaveBeenCalledWith("code", "ABC123");
    expect(details.eq).toHaveBeenCalledWith("visitor.token_hash", "returned-cookie-hash");
    expect(mocks.from).toHaveBeenCalledExactlyOnceWith("rooms");
    expect(JSON.stringify(page)).not.toMatch(/answer_follows|answers_by_email|returned-cookie-hash|org-a|hidden-question/);
  });

  it.each([
    ["open", false, "after-ask"],
    ["closed", true, "check"],
    ["prepared", false, "off"],
  ] as const)("a %s room, no questions left, following %s gives %s", async (status, following, mode) => {
    mocks.follows = "on";
    const row = roomRow({ status });
    mocks.from.mockReturnValue(readQuery({ answers_by_email: true, workspace, demo: null, pin: [],
      visitor: [{ ask: [], answer_follows: following ? [{ room_id: row.id }] : [] }] }));
    mocks.rpc.mockResolvedValueOnce({ data: { ...snapshot(row), banned: false, readAt: now.getTime(), mine: [] } });
    expect((await audienceRoomPage("ABC123", feedOptions({}), "audience"))?.follow).toBe(mode);
  });

  it("skips follow data with the switch off and no visitor", async () => {
    mocks.token.mockResolvedValueOnce(null);
    mocks.rpc.mockResolvedValueOnce({ data: { ...snapshot(roomRow()), readAt: now.getTime() } });
    expect((await audienceRoomPage("ABC123", feedOptions({}), "answered"))?.follow).toBe("off");
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("keeps the original pin and room available if the optional joins fail", async () => {
    const failed = readQuery(null);
    failed.maybeSingle.mockResolvedValueOnce({ data: null, error: { code: "PGRST200" } });
    mocks.from.mockReturnValueOnce(failed);
    mocks.rpc.mockResolvedValueOnce({ data: { ...snapshot(roomRow()), banned: false, readAt: now.getTime(), upNextId: "top" } });
    expect(await audienceRoomPage("ABC123", feedOptions({}), "audience"))
      .toMatchObject({ follow: "off", feed: { upNextId: "top", room: { code: "ABC123" } } });
  });
});

describe("visit-triggered room opening", () => {
  const owner = { ...workspace, kind: "organization" as const };

  it("uses the verified list allowance once and refuses a foreign workspace before opening anything", async () => {
    mockHostRoom(roomRow());
    mocks.entitlements.mockResolvedValueOnce(PREMIUM);
    const current = (await currentWorkspace())!;
    await openDueRoomsForList(current);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("open_due_workspace_rooms", expect.objectContaining({
      p_workspace_id: workspace.id, p_participant_cap: PREMIUM.participantCap,
    }));
    expect(mocks.entitlements).toHaveBeenCalledTimes(1);
    expect(mocks.clerk).not.toHaveBeenCalled();
    mocks.rpc.mockClear();
    await expect(openDueRoomsForList({ ...current, workspace: { ...current.workspace, clerk_org_id: "org-b" } })).rejects.toThrow("Not allowed");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("uses the owner’s Backend API plan only for a saved occurrence that is due", async () => {
    const subscription = vi.fn();
    mocks.clerk.mockResolvedValueOnce({ billing: recordedBilling(new Set([owner.clerk_org_id]), subscription) });
    const planned = roomRow({ schedule_auto_open: true, starts_at: "2026-09-16T13:31:00Z" });
    expect(await openScheduledRoom({ room: planned, workspace: owner })).toBeNull();
    expect(mocks.clerk).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();

    await openScheduledRoom({ room: { ...planned, starts_at: now.toISOString() }, workspace: owner });
    expect(subscription).toHaveBeenCalledExactlyOnceWith(owner.clerk_org_id);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("open_due_room", expect.objectContaining({
      p_expected_start: now.toISOString(), p_participant_cap: PREMIUM.participantCap,
      p_ai_allowance: PREMIUM.aiQuestionLimit, p_branding: true,
    }));
    expect(mocks.caller).not.toHaveBeenCalled();
  });

  it("keeps stored room caps when Clerk fails and logs only the room id", async () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.clerk.mockRejectedValueOnce(new Error("Clerk unavailable"));
    await openScheduledRoom({ room: roomRow({ schedule_auto_open: true, starts_at: now.toISOString() }), workspace: owner });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("open_due_room_with_saved_caps", expect.objectContaining({
      p_free_participant_cap: FREE.participantCap, p_free_ai_allowance: FREE.aiQuestionLimit,
    }));
    expect(warning).toHaveBeenCalledExactlyOnceWith("Scheduled opening could not read billing", roomRow().id);
    warning.mockRestore();
  });
});

describe("member room mapping", () => {
  it.each(["pinned", null])("uses the untimed console's own top pin (%s) with no extra read", async upNextId => {
    mockHostRoom(roomRow({ current_session_id: "current" }));
    mocks.rpc.mockImplementation(async (name: string) => ({
      data: name === "console_question_page" ? { ...consolePage(), upNextId } : { surveys: [] }, error: null,
    }));
    expect((await hostRoomView("ABC123"))?.upNextId).toBe(upNextId);
    expect(mocks.from).not.toHaveBeenCalledWith("questions");
  });

  it("reads the pin separately when the feed has no pin field", async () => {
    mockHostRoom(roomRow({ current_session_id: "current" }));
    expect((await hostRoomView("ABC123", undefined, "audience"))?.upNextId).toBeNull();
    expect(mocks.from).toHaveBeenCalledWith("questions");
  });

  it("selects only waiting question IDs for this Moderate page, excluding lookahead", async () => {
    mocks.follows = "on";
    const follows = readQuery(Array.from({ length: 50 }, (_, i) => ({ question_id: "q" + i })).filter((_, i) => i !== 1 && i !== 2));
    mockHostRoom(roomRow({ answers_by_email: true }), follows);
    const rows = Array.from({ length: 51 }, (_, index) => ({
      ...snapshot(roomRow()).questions[0], id: `q${index}`, status: "approved",
      participant_id: index === 50 ? "lookahead" : index === 1 ? "commented" : index === 2 ? "ordinary" : "asking",
      answer_body: index === 1 ? "A public answer" : null,
    }));
    mocks.rpc.mockImplementation((name: string) => Promise.resolve({
      data: name === "prepare_answer_send" ? { answers: 55, people: 2, questions: [{ question: "Extra", answer: "Hidden" }] }
        : name === "console_question_page" ? consolePage(rows) : name === "room_surveys" ? { surveys: [] } : [], error: null,
    }));
    const view = await hostRoomView("ABC123");
    expect(follows.select.mock.calls).toEqual([["question_id"]]);
    expect(follows.eq.mock.calls).toEqual([["room_id", "room-a"]]);
    // Only rows without a written answer can wait, so q1 is never looked up.
    expect(follows.in.mock.calls).toEqual([["question_id", rows.slice(0, 50).filter(q => !q.answer_body).map(q => q.id)]]);
    expect(view!.questions).toHaveLength(50);
    expect(mocks.clerk).not.toHaveBeenCalled();
    expect(view!.readyAnswers).toEqual({ answers: 55, people: 2 });
    expect(mocks.rpc).toHaveBeenCalledWith("prepare_answer_send", expect.objectContaining({ p_reserve: false }));
    expect(mocks.rpc).not.toHaveBeenCalledWith("preview_answer_send", expect.anything());
    expect(view!.questions.filter(q => q.emailWaiting)).toHaveLength(48);
    expect(view!.nextCursor).not.toMatch(/emailWaiting|participant/);
  });

  it("selects just waiting IDs in Answered without reading send totals", async () => {
    const follows = readQuery([{ question_id: "spoken" }]);
    mockHostRoom(roomRow({ answers_by_email: true }), follows);
    mocks.rpc.mockImplementation((name: string) => Promise.resolve({
      data: name === "console_question_page" ? consolePage([{
        ...snapshot(roomRow()).questions[0], id: "spoken", status: "answered", answer_body: null,
      }]) : name === "room_surveys" ? { surveys: [] } : [], error: null,
    }));
    const view = await hostRoomView("ABC123", undefined, "answered");
    expect(view!.questions[0]).toMatchObject({ id: "spoken", emailWaiting: true });
    expect(follows.select.mock.calls).toEqual([["question_id"]]);
    expect(follows.in.mock.calls).toEqual([["question_id", ["spoken"]]]);
    expect(mocks.rpc).not.toHaveBeenCalledWith("prepare_answer_send", expect.anything());
    expect(view).not.toHaveProperty("readyAnswers");
  });

  it("skips the waiting read when every row on the page has a written answer", async () => {
    const follows = readQuery([{ question_id: "written" }]);
    mockHostRoom(roomRow({ answers_by_email: true }), follows);
    mocks.rpc.mockImplementation((name: string) => Promise.resolve({
      data: name === "console_question_page" ? consolePage([
        { ...snapshot(roomRow()).questions[0], id: "written", status: "answered", answer_body: "Said and written" },
        { ...snapshot(roomRow()).questions[0], id: "spaces", status: "answered", answer_body: "  Indented  " },
      ]) : name === "room_surveys" ? { surveys: [] } : [], error: null,
    }));
    const view = await hostRoomView("ABC123", undefined, "answered");
    expect(follows.select).not.toHaveBeenCalled();
    expect(view!.questions.filter(q => q.emailWaiting)).toHaveLength(0);
  });

  it("keeps the setting private to the owning console and excludes both ways to identify the demo", async () => {
    const { rooms } = mockHostRoom(roomRow({ answers_by_email: true }));
    vi.stubEnv("DEMO_ROOM_CODE", "");
    try {
      expect(await hostRoomView("ABC123")).not.toHaveProperty("answersByEmail");
      rooms.select.mockClear(); // Isolate the foreign request from the rollback queue read.
      mocks.follows = "on";
      mocks.caller.mockResolvedValueOnce({ userId: "b", orgId: "org-b", orgRole: "org:admin" });
      expect(await hostRoomView("ABC123")).toBeNull();
      expect(rooms.select).not.toHaveBeenCalledWith(expect.stringContaining("answers_by_email"));
      expect(await hostRoomView("ABC123")).toMatchObject({ answersByEmail: true });
      vi.stubEnv("DEMO_ROOM_CODE", "ABC123");
      expect(await hostRoomView("ABC123")).not.toHaveProperty("answersByEmail");
      vi.stubEnv("DEMO_ROOM_CODE", "");
      rooms.maybeSingle.mockResolvedValue({ data: { ...roomRow(), workspace, demo: { room_id: "room-a" } }, error: null, count: undefined });
      expect(await hostRoomView("ABC123")).not.toHaveProperty("answersByEmail");
    } finally { vi.unstubAllEnvs(); }
  });

  it.each([["off", false], ["mock", true], ["https://invoices.example.test", true]] as const)(
    "passes invoice availability from %s to workspace and console views while preserving billing permission", async (invoiceUrl, invoicesEnabled) => {
      mocks.invoiceUrl = invoiceUrl;
      mockHostRoom(roomRow());
      const current = await currentWorkspace();
      const room = await hostRoomView("ABC123");
      expect(current?.view).toMatchObject({ organization: "org-a", canBilling: true, invoicesEnabled });
      expect(room?.workspace).toMatchObject({ organization: "org-a", canBilling: true, invoicesEnabled });
    },
  );
  it.each(["moderate", "audience", "answered"] as const)("scopes %s feed in SQL before pagination without reading a visitor cookie", async view => {
    mockHostRoom(roomRow());
    const cursor = { bucket: 1, pin: 1, score: -1, time: "123456", id: "00000000-0000-4000-8000-000000000001" };
    const rows = Array.from({ length: 51 }, (_, index) => ({ ...snapshot(roomRow()).questions[0],
      id: `question-${index}`, status: "approved", cursor: { ...cursor, time: String(123456 + index) } }));
    mocks.rpc.mockImplementation((name: string) => Promise.resolve({
      data: name === "question_feed" ? rows : name === "console_question_page" ? consolePage(rows) : emptyReport, error: null,
    }));
    const result = await hostRoomView("ABC123", { sort: "recent", cursor: JSON.stringify(cursor) }, view);
    if (view === "audience") {
      expect(mocks.rpc).toHaveBeenCalledWith("question_feed", {
        p_room_id: "room-a", p_participant_id: undefined, p_moderator: false,
        p_sort: "recent", p_after: cursor, p_limit: 50, p_view: "active",
      });
    } else {
      expect(mocks.rpc).toHaveBeenCalledWith("console_question_page", {
        p_room_id: "room-a", p_sort: "recent", p_after: cursor, p_view: view === "moderate" ? "queue" : "answered",
      });
      expect(result?.questionSnapshot).toBe("5:6:");
    }
    // undefined is omitted in transport, selecting question_feed's SQL default
    // null. These unit assertions prove the request, not SQL visibility itself.
    expect(mocks.token).not.toHaveBeenCalled();
    expect(result?.questions).toHaveLength(50);
    expect(result?.nextCursor).toBe(JSON.stringify({ ...rows[49].cursor, view, ranked: 50 }));
    expect(JSON.parse(result!.nextCursor!)).toEqual({
      bucket: 1, pin: 1, score: -1, time: "123505", id: cursor.id, view, ranked: 50,
    });
    expect(feedOptions({ cursor: result!.nextCursor! }, view).cursor).toBe(result?.nextCursor);
    expect(feedOptions({ cursor: result!.nextCursor! }, view === "moderate" ? "audience" : "moderate").cursor).toBeNull();
    expect(result?.questions[0].participantId).toBe(view !== "audience" ? "PARTICIPANT-ID-CANARY" : null);
  });

  it("preserves the default member feed for an independently authorized ban-only reader", async () => {
    mocks.follows = "on";
    mockHostRoom(roomRow({ answers_by_email: true }));
    mocks.rpc.mockImplementation((name: string) => Promise.resolve({
      data: name === "question_feed" ? [{ ...snapshot(roomRow()).questions[0], answer_body: null }] : [], error: null,
    }));
    mocks.caller.mockResolvedValue({ userId: "user-a", orgId: "org-a", orgRole: "org:moderator" });
    const original = PERMISSIONS_BY_ROLE.moderator;
    try {
      PERMISSIONS_BY_ROLE.moderator = ["room:read", "participant:ban"];
      const result = await hostRoomView("ABC123");
      expect(result?.workspace).toMatchObject({ canModerate: false, canBan: true });
      expect(result!.questions[0]).not.toHaveProperty("emailWaiting");
      expect(mocks.from).not.toHaveBeenCalledWith("answer_follows");
      expect(mocks.from).not.toHaveBeenCalledWith("email_waiting_questions");
      expect(mocks.rpc).toHaveBeenCalledWith("question_feed", expect.objectContaining({ p_moderator: true, p_view: "queue", p_participant_id: undefined }));
    } finally { PERMISSIONS_BY_ROLE.moderator = original; }
  });

  it("requires the same question:moderate permission for the answered route as for its tab", async () => {
    mockHostRoom(roomRow());
    mocks.caller.mockResolvedValue({ userId: "user-a", orgId: "org-a", orgRole: "org:moderator" });
    const original = PERMISSIONS_BY_ROLE.moderator;
    try {
      PERMISSIONS_BY_ROLE.moderator = ["room:read", "participant:ban"];
      expect(await hostRoomView("ABC123", { sort: "top", cursor: null }, "answered")).toBeNull();
      expect(mocks.rpc).not.toHaveBeenCalled();
    } finally { PERMISSIONS_BY_ROLE.moderator = original; }
  });

  it.each(["moderate", "audience", "answered"] as const)("keeps the %s view behind owning-workspace room:read", async view => {
    mockHostRoom(roomRow());
    mocks.caller.mockResolvedValue({ userId: "user-b", orgId: "org-b", orgRole: "org:admin" });
    expect(await hostRoomView("ABC123", { sort: "top", cursor: null }, view)).toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.token).not.toHaveBeenCalled();
  });

  it("derives profile custom-page capabilities independently of billing entitlements", async () => {
    mockHostRoom(roomRow());
    mocks.caller.mockResolvedValue({ userId: "user-a", orgId: "org-a", orgRole: "org:moderator" });
    const original = PERMISSIONS_BY_ROLE.moderator;
    try {
      PERMISSIONS_BY_ROLE.moderator = ["room:read", "token:manage"];
      expect((await hostRoomView("ABC123"))?.workspace).toMatchObject({ canTokens: true, canManage: false, plan: "Free" });
      PERMISSIONS_BY_ROLE.moderator = ["room:read", "room:manage"];
      expect((await hostRoomView("ABC123"))?.workspace).toMatchObject({ canTokens: false, canManage: true });
    } finally { PERMISSIONS_BY_ROLE.moderator = original; }
  });

  it("uses one fresh room_session_report per closed render for both report and survey-management props", async () => {
    mockHostRoom(roomRow({ status: "closed", closed_at: now.toISOString() }));
    const result = { ...emptyReport, participants: 4, engaged: 3, engagedPercent: 75, surveys: [{ kind: "choice", correctOptionId: null,
      id: "00000000-0000-4000-8000-000000000001", question: "Private results", mode: "single", status: "closed", resultsPublic: false,
      position: 1, respondents: 2, options: [
        { id: "00000000-0000-4000-8000-000000000002", label: "First", position: 1, count: 2 },
        { id: "00000000-0000-4000-8000-000000000003", label: "Second", position: 2, count: 0 },
      ],
    }] };
    mocks.rpc.mockImplementation((name: string) => Promise.resolve({ data: name === "room_session_report" ? result : consolePage(), error: null }));
    const first = await hostRoomView("ABC123");
    expect(first?.report).toEqual(result);
    expect(first?.surveys).toBe(first?.report?.surveys);
    expect(mocks.rpc.mock.calls.filter(([name]) => name === "room_session_report")).toEqual([["room_session_report", { p_room_id: "room-a", p_workspace_id: workspace.id }]]);
    result.surveys[0].respondents = 3;
    const polled = await hostRoomView("ABC123");
    expect(polled?.report?.surveys[0].respondents).toBe(3);
    expect(first?.report?.surveys[0].respondents).toBe(2);
    expect(mocks.rpc.mock.calls.filter(([name]) => name === "room_session_report")).toHaveLength(2);
  });

  it("room:read alone reads the closed report; survey:manage alone does not read the console", async () => {
    mockHostRoom(roomRow({ status: "closed", closed_at: now.toISOString() }));
    mocks.caller.mockResolvedValue({ userId: "user-a", orgId: "org-a", orgRole: "org:moderator" });
    const original = PERMISSIONS_BY_ROLE.moderator;
    try {
      PERMISSIONS_BY_ROLE.moderator = ["room:read"];
      expect(await hostRoomView("ABC123")).toMatchObject({ report: emptyReport, surveys: [], workspace: { canSurvey: false, canManage: false } });
      expect(mocks.rpc.mock.calls.filter(([name]) => name === "room_session_report")).toHaveLength(1);
      mocks.rpc.mockClear();
      PERMISSIONS_BY_ROLE.moderator = ["survey:manage"];
      expect(await hostRoomView("ABC123")).toBeNull();
      expect(mocks.rpc).not.toHaveBeenCalled();
    } finally { PERMISSIONS_BY_ROLE.moderator = original; }
  });

  it.each(["open", "prepared"])("keeps the Report absent in %s rooms", async status => {
    mockHostRoom(roomRow({ status, opened_at: status === "prepared" ? null : now.toISOString() }));
    expect((await hostRoomView("ABC123"))?.report).toBeNull();
    expect(mocks.rpc).toHaveBeenCalledWith("room_surveys", { p_room_id: "room-a" });
    expect(mocks.rpc.mock.calls.filter(([name]) => name === "room_session_report")).toHaveLength(0);
  });

  it("returns no closed report for another workspace", async () => {
    mockHostRoom(roomRow({ status: "closed", closed_at: now.toISOString() }));
    mocks.caller.mockResolvedValue({ userId: "user-b", orgId: "org-b", orgRole: "org:admin" });
    expect(await hostRoomView("ABC123")).toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each(["org:admin", "org:moderator"])("exposes canSurvey from survey:manage for %s on Free", async orgRole => {
    mockHostRoom(roomRow());
    mocks.caller.mockResolvedValue({ userId: "user-a", orgId: "org-a", orgRole });
    expect((await hostRoomView("ABC123"))?.workspace).toMatchObject({ canSurvey: true, canManage: orgRole === "org:admin" });
  });

  it.each([
    { starts_at: null, starts_tz: null },
    { starts_at: "2026-09-17T16:00:00Z", starts_tz: "Europe/Warsaw" },
  ])("preserves prepared state and schedule $starts_at without elapsed epoch time", async (schedule) => {
    const row = roomRow({ status: "prepared", opened_at: null, ...schedule });
    const queries = mockHostRoom(row);
    const view = await hostRoomView("abc123");
    expect(view?.room).toMatchObject({
      status: "prepared", cap: null, openFor: null, openedAt: null,
      createdAt: row.created_at, startsAt: schedule.starts_at, startsTz: schedule.starts_tz, sessionTimeZone: schedule.starts_tz ?? "UTC",
      description: "HOST-NOTE-CANARY",
    });
    expect(queries.rooms.eq).toHaveBeenCalledWith("code", "ABC123");
    expect(queries.rooms.select.mock.calls[0][0]).toContain("created_at, starts_at, starts_tz");
    expect(queries.rooms.select.mock.calls[0][0]).toContain("workspace:workspaces!rooms_workspace_id_fkey(id, kind, clerk_org_id)");
    expect(mocks.from).not.toHaveBeenCalledWith("workspaces");
    expect(view?.room).not.toHaveProperty("workspace");
    expect(view).toMatchObject({ questions: [], nextCursor: null, room: { here: 0, questionCount: 0, waiting: 0, joinedTotal: 0 } });
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("room_surveys", { p_room_id: row.id });
    expect(queries.stats.in).not.toHaveBeenCalled();
  });

  it.each([
    { status: "open", closed_at: null, expectedElapsed: "1 min", expectedClosed: null },
    { status: "closed", closed_at: "2026-09-16T13:29:30Z", expectedElapsed: "—", expectedClosed: "Sep 16" },
  ])("preserves $status status, stamped cap and existing labels", async ({ status, closed_at, expectedElapsed, expectedClosed }) => {
    mockHostRoom(roomRow({ status, closed_at }));
    expect((await hostRoomView("ABC123"))?.room).toMatchObject({
      status, cap: 100, openFor: expectedElapsed, closedOn: expectedClosed,
      openedAt: "2026-09-16T13:28:30Z", startsAt: null, startsTz: null,
    });
  });

  // `purgeNote` was minted null and read by nothing until the purge existed
  // (BACKLOG, `011` round 8). Only closed rooms with a deadline get a countdown.
  it.each([
    { status: "closed", closed_at: "2026-09-16T13:29:30Z", purge_after: "2026-10-16T13:29:30Z", expected: "deleted in 29 days" },
    { status: "closed", closed_at: "2026-08-18T13:29:30Z", purge_after: "2026-09-17T13:29:30Z", expected: "deleted in 23 hours" },
    { status: "closed", closed_at: "2026-08-16T13:29:30Z", purge_after: "2026-09-15T13:29:30Z", expected: "due for deletion" },
    { status: "open", closed_at: null, purge_after: null, expected: null },
    { status: "prepared", closed_at: null, purge_after: null, expected: null },
  ])("maps a $status room's purge_after $purge_after to its deletion note", async ({ status, closed_at, purge_after, expected }) => {
    mockHostRoom(roomRow({ status, closed_at, purge_after, ...(status === "prepared" ? { opened_at: null } : {}) }));
    expect((await hostRoomView("ABC123"))?.room.purgeNote).toBe(expected);
  });

  it("maps a closed repeating room without a deadline to no deletion note", async () => {
    mockHostRoom(roomRow({ status: "closed", closed_at: "2026-09-16T13:29:30Z", purge_after: null,
      starts_at: "2026-09-23T13:29:30Z", starts_tz: "UTC", schedule_repeat: "week" }));
    expect((await hostRoomView("ABC123"))?.room.purgeNote).toBeNull();
  });

  it("withholds purgeNote on a closed configured demo room, which the purge excludes", async () => {
    vi.stubEnv("DEMO_ROOM_CODE", "ABC123");
    try {
      mockHostRoom(roomRow({ status: "closed", closed_at: "2026-09-16T13:29:30Z", purge_after: "2026-10-16T13:29:30Z" }));
      expect((await hostRoomView("ABC123"))?.room.purgeNote).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("keeps absent raw opening time null instead of manufacturing elapsed time", async () => {
    mockHostRoom(roomRow({ opened_at: null }));
    expect((await hostRoomView("ABC123"))?.room).toMatchObject({ openedAt: null, openFor: null });
  });

  it("rejects unexpected runtime status", async () => {
    mockHostRoom(roomRow({ status: "future" }));
    await expect(hostRoomView("ABC123")).rejects.toThrow("invalid_room_status");
  });

  it("refuses a prepared room belonging to another workspace before reading questions or stats", async () => {
    const queries = mockHostRoom(roomRow({ status: "prepared", opened_at: null }));
    mocks.caller.mockResolvedValue({ userId: "user-b", orgId: "org-b", orgRole: "org:admin" });
    expect(await hostRoomView("ABC123")).toBeNull();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(queries.stats.in).not.toHaveBeenCalled();
    expect(mocks.entitlements).not.toHaveBeenCalled();
  });
});

describe("public snapshot mapping", () => {
  const survey = { kind: "choice", correctOptionId: null,
    id: "00000000-0000-4000-8000-000000000001", question: "Shared survey", mode: "single", status: "live", resultsPublic: false,
    options: [
      { id: "00000000-0000-4000-8000-000000000002", label: "First", position: 1, count: 934967 },
      { id: "00000000-0000-4000-8000-000000000003", label: "Second", position: 2, count: 0 },
    ], respondents: 934967, mine: [], participant_ids: ["PRIVATE-PARTICIPANT"],
  };

  it.each([null, "returned-cookie-hash"])("signals cookie readiness without serializing the credential (%s)", async hash => {
    mocks.token.mockResolvedValue(hash);
    const source = snapshot(roomRow());
    mocks.rpc.mockResolvedValue({ data: { ...source, banned: false, visitorName: null, questions: [] }, error: null });
    const result = await roomView("ABC123");
    expect(result?.hasVisitorCookie).toBe(hash !== null);
    expect(JSON.stringify(result)).not.toContain("returned-cookie-hash");
  });

  it("bootstraps on load only in an open, unbanned room without a returned cookie", () => {
    const screen = readFileSync(new URL("../../src/components/screens/RoomPage.tsx", import.meta.url), "utf8");
    expect(screen).toMatch(/if \(open && !banned && !hasVisitorCookie && navigator\.cookieEnabled\) void prepare\(\);/);
  });

  it("keeps the session and starting length on the presenter side of the wall", async () => {
    const room = roomRow({ question_minutes: 5 });
    const source = snapshot(room);
    const timer = { questionId: "question-a", roundId: "round", state: "running", endsAt: 1000 };
    mocks.rpc.mockResolvedValue({ data: { ...source, banned: false, timer, readAt: 500, sessionId: "current",
      questions: [{ ...source.questions[0], status: "approved" }] }, error: null });
    const publicWall = await projectorView(room.code);
    expect(publicWall?.timer).toEqual({ ...timer, readAt: 500 });
    expect(publicWall).not.toHaveProperty("timing");
    expect(publicWall).not.toHaveProperty("sessionId");
    const round = readQuery({ started_minutes: 8 });
    mocks.from.mockReturnValueOnce(round);
    const presenter = await presenterSnapshot({ room, workspace: { ...workspace, kind: "organization" } });
    expect(round.eq.mock.calls).toEqual([["room_id", room.id], ["round_id", timer.roundId]]);
    expect(presenter?.timing).toEqual({ organization: workspace.clerk_org_id, sessionId: "current",
      startedMinutes: 8, minutes: 5, nextQuestionId: null });
  });

  it("redacts private replies even on presenter rows held outside the wall prefix", async () => {
    const source = snapshot(roomRow());
    mocks.rpc.mockResolvedValue({ data: { ...source, banned: false, sessionId: "current", questions: [] }, error: null });
    const held = readQuery([{ ...source.questions[0], status: "approved", unpublished_email_reply: true, answer_body: "Private" }]);
    held.in.mockReturnThis();
    mocks.from.mockReturnValueOnce(held);
    const wall = await presenterSnapshot({ room: roomRow(), workspace: { ...workspace, kind: "organization" } }, ["question-a"]);
    expect(held.select).toHaveBeenCalledWith(expect.stringContaining("unpublished_email_reply"));
    expect(wall?.heldQuestions).toMatchObject([{ id: "question-a", answer: null }]);
  });

  it("keeps the AI source only on the visitor's own rejected question", async () => {
    const source = snapshot(roomRow());
    const row = source.questions[0];
    const questions = [
      { ...row, status: "approved", mine: false, moderation_source: "ai" },
      { ...row, status: "pending", moderation_source: "person" },
      { ...row, status: "hidden", mine: false, moderation_source: "ai" },
      { ...row, status: "hidden", moderation_source: "person" },
      { ...row, status: "hidden", moderation_source: "ai" },
    ];
    mocks.rpc.mockResolvedValue({ data: { ...source, banned: false, questions }, error: null });
    const result = await roomView("ABC123");
    expect(result?.questions).toHaveLength(5);
    for (const publicQuestion of result!.questions.slice(0, 4)) {
      expect(publicQuestion).not.toHaveProperty("moderationSource");
    }
    expect(result?.questions[4]).toHaveProperty("moderationSource", "ai");
  });

  it("mints an audience cursor that only the public live view accepts", async () => {
    const source = snapshot(roomRow());
    const cursor = { bucket: 1, pin: 1, score: -1, time: "123456", id: "00000000-0000-4000-8000-000000000001" };
    const questions = Array.from({ length: 51 }, (_, index) => ({ ...source.questions[0],
      id: `question-${index}`, status: "approved", cursor: { ...cursor, time: String(123456 + index) } }));
    mocks.rpc.mockResolvedValue({ data: { ...source, banned: false, questions, survey: null }, error: null });
    const result = await roomView("ABC123");
    const minted = JSON.parse(result!.nextCursor!);
    expect(minted).toEqual({ bucket: 1, pin: 1, score: -1, time: "123505", id: cursor.id, view: "audience", ranked: 50 });
    const options = feedOptions({ sort: "top", cursor: result!.nextCursor! });
    expect(options.cursor).toBe(result?.nextCursor);
    expect(feedOptions({ cursor: result!.nextCursor! }, "audience").cursor).toBe(result?.nextCursor);
    expect(feedOptions({ cursor: result!.nextCursor! }, "moderate").cursor).toBeNull();
    await roomView("ABC123", options);
    expect(mocks.rpc).toHaveBeenLastCalledWith("public_room_snapshot", {
      p_code: "ABC123", p_token_hash: "returned-cookie-hash", p_sort: "top", p_after: minted, p_limit: 50, p_view: "active",
    });
  });

  it("carries the numbered rows forward so the next page goes on from them", async () => {
    // Owner, `2026-12-05`: page 2 of a 72-question room restarted at 01.
    const source = snapshot(roomRow());
    const cursor = { bucket: 1, pin: 0, score: -1, time: "123456", id: "00000000-0000-4000-8000-000000000001" };
    const statuses = ["pending", "answered", "hidden"];
    const questions = Array.from({ length: 51 }, (_, index) => ({ ...source.questions[0], id: `question-${index}`,
      status: index < 3 ? statuses[index] : "approved", cursor: { ...cursor, time: String(123456 + index) } }));
    mocks.rpc.mockResolvedValue({ data: { ...source, banned: false, questions, survey: null }, error: null });
    const second = await roomView("ABC123", { sort: "top", cursor: JSON.stringify({ ...cursor, view: "audience", ranked: 50 }) });
    // 50 rows on this page, three of them unnumbered: 50 before + 47.
    expect(JSON.parse(second!.nextCursor!)).toMatchObject({ view: "audience", ranked: 97 });
    mockHostRoom(roomRow());
    mocks.rpc.mockImplementation((name: string) => Promise.resolve({ data: name === "console_question_page" ? consolePage(questions) : emptyReport, error: null }));
    const console = await hostRoomView("ABC123", { sort: "top", cursor: JSON.stringify({ ...cursor, view: "moderate", ranked: 50 }) });
    expect(JSON.parse(console!.nextCursor!)).toMatchObject({ view: "moderate", ranked: 97 });
  });

  it.each([false, true])("never forwards unanswered live counts on audience or projector with resultsPublic=%s", async resultsPublic => {
    const raw = { ...survey, resultsPublic };
    const source = { ...snapshot(roomRow()), banned: false, survey: raw, surveys: [raw] };
    mocks.rpc.mockResolvedValue({ data: source, error: null });
    const audience = await roomView("ABC123"), wall = await projectorView("ABC123");
    expect(audience?.survey).toEqual(wall?.survey);
    expect(audience?.survey).toHaveProperty("options", expect.any(Array));
    expect(audience?.survey?.kind !== "word_cloud" && audience?.survey?.options).toHaveLength(2);
    for (const view of [audience, wall]) {
      expect(JSON.stringify(view)).not.toContain("934967");
      expect(JSON.stringify(view)).not.toContain("PRIVATE-PARTICIPANT");
      expect(view?.survey).not.toHaveProperty("respondents");
    }
  });

  it("allowlists only the opaque logo key, never its owner or byte payload", async () => {
    const source = snapshot(roomRow());
    const key = "00000000-0000-4000-8000-000000000099";
    mocks.rpc.mockResolvedValue({ data: { ...source, room: { ...source.room, logoKey: key,
      workspace_id: "PRIVATE-LOGO-OWNER", bytes: "PRIVATE-LOGO-BYTES", branding_enabled: true } }, error: null });
    const view = await roomView("ABC123");
    expect(view?.room.logoKey).toBe(key);
    expect(view?.room.branded).toBe(false);
    expect(JSON.stringify(view)).not.toMatch(/PRIVATE-LOGO|branding_enabled|workspace_id/);
  });

  it.each([true, false, undefined, "true", 1])("requires a literal boolean stamp (%s) on both public surfaces", async branded => {
    const source = snapshot(roomRow());
    mocks.rpc.mockResolvedValue({ data: { ...source, room: { ...source.room, branded, brand: { scheme: "lake", color: null } } }, error: null });
    for (const read of [roomView, projectorView]) {
      const room = (await read("ABC123"))?.room;
      expect(room?.branded).toBe(branded === true);
      if (branded === true) expect(room?.brand?.input).toBe("#2563EB");
      else expect(room?.brand).toBeNull();
    }
  });

  it.each([{ scheme: "custom", color: "red" }, { scheme: "lake", color: "red" }, { scheme: "unknown", color: "#235A79" }, { scheme: "askone" }])(
    "falls back to the base palette for %j", async brand => {
      const source = snapshot(roomRow());
      mocks.rpc.mockResolvedValue({ data: { ...source, room: { ...source.room, branded: true, brand } }, error: null });
      expect((await roomView("ABC123"))?.room).toMatchObject({ branded: true, brand: null });
    },
  );

  it("reports the configured demo as unbranded even when it is stamped", async () => {
    const source = snapshot(roomRow());
    vi.stubEnv("DEMO_ROOM_CODE", "ABC123");
    try {
      mocks.rpc.mockResolvedValue({ data: { ...source, room: { ...source.room, branded: true, brand: { scheme: "lake" } } }, error: null });
      expect((await roomView("abc123"))?.room).toMatchObject({ branded: false, brand: null });
      expect((await projectorView("ABC123"))?.room).toMatchObject({ branded: false, brand: null });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("reveals answered live totals to the audience while the projector supplies no identity", async () => {
    const source = { ...snapshot(roomRow()), banned: false };
    mocks.rpc.mockImplementation((_name: string, args: { p_token_hash?: string }) => Promise.resolve({
      data: { ...source, survey: { ...survey, resultsPublic: true, mine: args.p_token_hash ? [survey.options[0].id] : [] },
        surveys: [{ ...survey, resultsPublic: true, mine: args.p_token_hash ? [survey.options[0].id] : [] }] }, error: null,
    }));
    expect((await roomView("ABC123"))?.survey).toMatchObject({ disclosure: { state: "visible", aggregate: { respondents: 934967 } }, mine: [survey.options[0].id] });
    mocks.token.mockClear();
    const wall = await projectorView("ABC123");
    expect(wall?.survey).toHaveProperty("mine", []);
    expect(wall?.survey).not.toHaveProperty("respondents");
    expect(JSON.stringify(wall)).not.toContain("934967");
    expect(mocks.token).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenLastCalledWith("public_room_snapshot", {
      p_code: "ABC123", p_token_hash: undefined, p_sort: "top", p_after: undefined, p_limit: 8,
    });
  });

  it("keeps closed revealed totals on audience and projector for a visitor who never answered", async () => {
    const closed = { ...survey, status: "closed", resultsPublic: true };
    mocks.rpc.mockResolvedValue({ data: { ...snapshot(roomRow()), banned: false, survey: closed, surveys: [closed] }, error: null });
    for (const view of [await roomView("ABC123"), await projectorView("ABC123")]) {
      expect(view?.survey).toMatchObject({ status: "closed", mine: [], disclosure: { state: "visible", aggregate: { respondents: 934967, options: [{ count: 934967 }, { count: 0 }] } } });
    }
  });

  it("shrinks only the projector question list to five while a survey is visible", async () => {
    const base = snapshot(roomRow());
    const questions = Array.from({ length: 8 }, (_, index) => ({ ...base.questions[0], id: `q-${index}` }));
    mocks.rpc.mockResolvedValue({ data: { ...base, banned: false, survey, surveys: [survey], questions }, error: null });
    expect((await roomView("ABC123"))?.questions).toHaveLength(8);
    expect((await projectorView("ABC123"))?.questions).toHaveLength(5);
    mocks.rpc.mockResolvedValue({ data: { ...base, banned: false, survey: null, surveys: [], questions }, error: null });
    expect((await projectorView("ABC123"))?.questions).toHaveLength(8);
  });

  it.each([
    { starts_at: null, starts_tz: null },
    { starts_at: "2026-09-17T16:00:00Z", starts_tz: "Europe/Warsaw" },
  ])("allowlists prepared schedule $starts_at and removes all participant state", async (schedule) => {
    const source = snapshot(roomRow({ status: "prepared", opened_at: null, ...schedule }));
    mocks.rpc.mockResolvedValue({ data: {
      ...source,
      room: { ...source.room, description: "HOST-NOTE-CANARY", id: "ROOM-ID-CANARY", workspace_id: "WORKSPACE-ID-CANARY" },
      survey: { question: "PRIVATE-SURVEY-CANARY" },
      surveys: [{ question: "PRIVATE-SURVEY-CANARY" }],
      participant: { token_hash: "TOKEN-HASH-CANARY" },
    }, error: null });
    expect(await roomView("ABC123")).toEqual({
      room: {
        code: "ABC123", name: "Workshop", status: "prepared", here: 0, logoKey: null, cap: null, branded: false, brand: null,
        questionCount: 0, moderated: true, openFor: null, closedOn: null,
        startsAt: schedule.starts_at, startsTz: schedule.starts_tz, sessionStartedAt: null, nextAutoOpenAt: null,
      },
      questions: [], nextCursor: null, answeredCount: 0, visitorName: null, hasVisitorCookie: false, banned: false, banExpiresAt: null,
      nameBlockedUntil: null, waitingOnModeration: 0,
      survey: null, surveys: [],
    });
    expect(mocks.rpc).toHaveBeenCalledWith("public_room_snapshot", {
      p_code: "ABC123", p_token_hash: "returned-cookie-hash", p_sort: "top", p_after: undefined, p_limit: 50, p_view: "active",
    });
    expect(mocks.caller).not.toHaveBeenCalled();
  });

  it.each([
    { status: "open", closed_at: null, expectedElapsed: "1 min", expectedClosed: null },
    { status: "closed", closed_at: "2026-09-16T13:29:30Z", expectedElapsed: "-", expectedClosed: "Sep 16" },
  ])("keeps $status data and visitor state while removing internal question identities", async ({ status, closed_at, expectedElapsed, expectedClosed }) => {
    const source = snapshot(roomRow({ status, closed_at }));
    source.banned = false;
    mocks.rpc.mockResolvedValue({ data: source, error: null });
    const view = await roomView("ABC123");
    expect(view?.room).toMatchObject({ status, cap: 100, openFor: expectedElapsed, closedOn: expectedClosed });
    expect(view).toMatchObject({ visitorName: "VISITOR-NAME-CANARY", banned: false, banExpiresAt: null,
      nameBlockedUntil: null, waitingOnModeration: 1 });
    expect(view?.questions[0]).toMatchObject({ mine: true, voted: true, participantId: null });
    expect(JSON.stringify(view)).not.toContain("PARTICIPANT-ID-CANARY");
  });

  it("maps only the active visitor-scoped naming-block expiry", async () => {
    const source = { ...snapshot(roomRow()), banned: false, nameBlockedUntil: "2026-09-17T13:30:00Z" };
    mocks.rpc.mockResolvedValue({ data: source, error: null });
    expect(await roomView("ABC123")).toMatchObject({
      visitorName: "VISITOR-NAME-CANARY", nameBlockedUntil: "2026-09-17T13:30:00Z",
    });
  });

  it("keeps null raw fields null in an opened snapshot", async () => {
    const source = snapshot(roomRow({ opened_at: null }));
    mocks.rpc.mockResolvedValue({ data: { ...source, room: { ...source.room, cap: null } }, error: null });
    expect((await roomView("ABC123"))?.room).toMatchObject({ cap: null, openFor: null });
  });

  it("rejects unexpected runtime status", async () => {
    mocks.rpc.mockResolvedValue({ data: snapshot(roomRow({ status: "future" })), error: null });
    await expect(roomView("ABC123")).rejects.toThrow("invalid_room_status");
  });

  it("uses the same prepared mapping for the projector without reading or forwarding a visitor cookie", async () => {
    mocks.rpc.mockResolvedValue({ data: snapshot(roomRow({ status: "prepared", opened_at: null })), error: null });
    expect(await projectorView("ABC123")).toMatchObject({ room: { status: "prepared", cap: null, openFor: null }, questions: [] });
    expect(mocks.token).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledWith("public_room_snapshot", {
      p_code: "ABC123", p_token_hash: undefined, p_sort: "top", p_after: undefined, p_limit: 8,
    });
  });

  it("preserves a missing room result", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    expect(await roomView("ABSENT")).toBeNull();
    expect(await projectorView("ABSENT")).toBeNull();
  });
});
