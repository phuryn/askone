import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { QUESTION_CONTROLS } from "@/lib/question-controls";
import { PRESENTER_TRANSITIONS } from "@/lib/presenter-controls";

const mock = vi.hoisted(() => ({
  caller: vi.fn(), room: vi.fn(), snapshot: vi.fn(), openScheduled: vi.fn(), limit: vi.fn(), rpc: vi.fn(),
  select: vi.fn(), eq: vi.fn(), one: vi.fn(), headers: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ env: () => ({ APP_URL: "https://askone.test" }) }));
vi.mock("next/headers", () => ({ headers: mock.headers, cookies: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); } }));
vi.mock("@/components/screens/PresenterScreen", () => ({ PresenterScreen: () => null }));
vi.mock("@/lib/qr", () => ({ joinCode: async (url: string) => ({ url }) }));
vi.mock("@/lib/session", () => ({ currentCaller: mock.caller }));
vi.mock("@/lib/rooms", () => ({
  resolveRoom: mock.room, presenterSnapshot: mock.snapshot, openScheduledRoom: mock.openScheduled,
}));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mock.limit }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: mock.rpc, from: () => ({ select: mock.select }) }) }));

import PresentPage from "@/app/rooms/[code]/present/page";
import { GET, POST } from "@/app/rooms/[code]/present/state/route";

const room = { id: "room-a", code: "ASK123", current_session_id: crypto.randomUUID() };
const workspace = { id: "workspace-a", kind: "organization", clerk_org_id: "org-a" };
const moderator = { userId: "user-a", orgId: "org-a", orgRole: "org:moderator" };
const questionId = "00000000-0000-4000-8000-000000000001";
const target = { organization: workspace.clerk_org_id, sessionId: room.current_session_id, questionId };
const args = { p_room_id: room.id, p_question_id: questionId };
const view = { room, questions: [], surveys: [] };
const ctx = { params: Promise.resolve({ code: "ask123" }) };
const url = `https://askone.test/rooms/${room.code}/present/state`;
const get = (cookie = "") => GET(new Request(url, { headers: { cookie } }), ctx);
const post = (body: Record<string, unknown> | string, cookie = "") => POST(new Request(url, {
  method: "POST", headers: { "content-type": "application/json", cookie },
  body: typeof body === "string" ? body : JSON.stringify(body),
}), ctx);

beforeEach(() => {
  vi.resetAllMocks();
  mock.headers.mockResolvedValue(new Headers({ "sec-fetch-site": "same-origin", host: "askone.test" }));
  mock.caller.mockResolvedValue(moderator);
  mock.room.mockResolvedValue({ room, workspace });
  mock.snapshot.mockResolvedValue(view);
  mock.select.mockReturnValue({ eq: mock.eq });
  mock.eq.mockReturnValue({ eq: mock.eq, maybeSingle: mock.one });
  mock.one.mockResolvedValue({ data: { status: "approved", pinned: true }, error: null });
  mock.rpc.mockResolvedValue({ data: true, error: null });
});

describe("presenter wall authorization at each entry point", () => {
  it.each([
    { name: "foreign moderator", caller: { ...moderator, orgId: "org-b" }, cookie: "" },
    { name: "non-moderator", caller: { ...moderator, orgRole: "org:member" }, cookie: "" },
    { name: "signed out", caller: null, cookie: "" },
    { name: "participant", caller: null, cookie: "askone_visitor=visitor" },
    { name: "anonymous host", caller: null, cookie: "askone_zoom_host=host; askone_meet_host=host" },
  ])("matches a missing room on the page, poll and write for $name", async ({ caller, cookie }) => {
    mock.caller.mockResolvedValue(caller);
    mock.headers.mockResolvedValue(new Headers({ "sec-fetch-site": "same-origin", host: "askone.test", cookie }));
    await expect(PresentPage(ctx)).rejects.toThrow("not found");
    for (const response of [await get(cookie), await post({ action: "markAnswered", questionId }, cookie),
      await post({ ...target, command: { action: "start", minutes: 5 } }, cookie),
      await post({ ...target, token: crypto.randomUUID() }, cookie),
      await post({ action: "pin", questionId }, cookie), await post({ action: "unpin", questionId }, cookie)]) {
      expect(response.status).toBe(404);
      expect(response.headers.has("location")).toBe(false);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(await response.text()).toBe("");
    }
    expect(mock.snapshot).not.toHaveBeenCalled();
    expect(mock.openScheduled).not.toHaveBeenCalled();
    expect(mock.limit).not.toHaveBeenCalled();
    expect(mock.rpc).not.toHaveBeenCalled();
  });

  it("permits the owning moderator and rejects missing and anonymous workspaces", async () => {
    expect(await PresentPage(ctx)).toBeTruthy();
    expect(mock.openScheduled).toHaveBeenCalledExactlyOnceWith({ room, workspace, caller: moderator });
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ view });
    expect(mock.room).toHaveBeenCalledWith(room.code);
    expect(mock.openScheduled).toHaveBeenCalledTimes(1);
    expect(mock.limit).toHaveBeenCalledExactlyOnceWith(workspace.id, moderator.userId, "presenter-poll", 30);
    for (const found of [null, { room, workspace: { ...workspace, kind: "zoom" } }]) {
      mock.room.mockResolvedValue(found);
      await expect(PresentPage(ctx)).rejects.toThrow("not found");
      expect((await get()).status).toBe(404);
      expect((await post({ action: "markAnswered", questionId })).status).toBe(404);
    }
  });

  it("returns uncached refusals when limited or downstream auth fails", async () => {
    mock.limit.mockResolvedValue({ retryAfter: 6 });
    for (const response of [await get(), await post({ action: "sendBack", questionId })]) {
      expect(response.status).toBe(429);
      expect(response.headers.get("retry-after")).toBe("6");
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
    expect(mock.snapshot).not.toHaveBeenCalled();
    expect(mock.rpc).not.toHaveBeenCalled();
    mock.caller.mockRejectedValue(new Error("Clerk unavailable"));
    expect((await get()).status).toBe(503);
    expect((await post({ action: "sendBack", questionId })).status).toBe(503);
  });
});

describe("presenter wall mutations", () => {
  it.each(Object.entries(PRESENTER_TRANSITIONS))("runs %s through the existing guarded status write", async (action, { from, to }) => {
    mock.one.mockResolvedValue({ data: { status: from, pinned: from === "approved" }, error: null });
    const response = await post({ action, questionId });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ view, undo: { action, questionId, wasPinned: from === "approved" } });
    expect(mock.limit).toHaveBeenCalledExactlyOnceWith(workspace.id, moderator.userId, "moderate", 120);
    expect(mock.eq.mock.calls).toEqual([["room_id", room.id], ["id", questionId]]);
    expect(mock.rpc).toHaveBeenCalledExactlyOnceWith("change_presenter_status", { ...args, p_from: [from], p_to: to });
  });

  it("binds timer writes to the rendered organization, session and round", async () => {
    const command = { action: "start", minutes: 5 };
    expect((await post({ ...target, command, organization: "org-b" })).status).toBe(409);
    expect((await post({ ...target, command, sessionId: crypto.randomUUID() })).status).toBe(409);
    expect((await post({ ...target, command: { action: "stop" } })).status).toBe(400);
    expect(mock.rpc).not.toHaveBeenCalled();
    expect((await post({ ...target, command })).status).toBe(200);
    expect(mock.rpc).toHaveBeenCalledExactlyOnceWith("change_question_timer", {
      ...args, p_workspace_id: workspace.id, p_session_id: target.sessionId, p_action: "start", p_minutes: 5,
    });
    mock.rpc.mockResolvedValueOnce({ error: { code: "PT409" } });
    expect((await post({ ...target, command: { action: "stop", roundId: crypto.randomUUID() } })).status).toBe(409);
  });

  it.each(["moveOn", "markAnswered"])("undoes %s with its console receipt", async action => {
    const roundId = crypto.randomUUID(), token = crypto.randomUUID();
    mock.rpc.mockResolvedValueOnce({ data: { token, transaction: "90" } });
    const response = await post({ ...target, command: { action, roundId } });
    expect(await response.json()).toEqual({ view, undo: { ...target, token } });
    expect(mock.rpc).toHaveBeenCalledExactlyOnceWith("change_question_timer", {
      ...args, p_workspace_id: workspace.id, p_session_id: target.sessionId, p_action: action, p_round_id: roundId,
    });
    expect((await post({ ...target, token })).status).toBe(200);
    expect(mock.rpc).toHaveBeenLastCalledWith("undo_console_question", { ...args, p_workspace_id: workspace.id, p_token: token });
    mock.rpc.mockResolvedValueOnce({ data: null });
    expect((await post({ ...target, token })).status).toBe(409);
  });

  it("sends undo to the scoped SQL and treats a stale row as a conflict", async () => {
    const input = { action: "sendBack", questionId, wasPinned: true };
    expect((await post(input)).status).toBe(200);
    expect(mock.rpc).toHaveBeenCalledExactlyOnceWith("undo_presenter_question", {
      ...args, p_workspace_id: workspace.id, p_action: "sendBack", p_was_pinned: true,
    });
    mock.rpc.mockResolvedValue({ data: false, error: null });
    const stale = await post(input);
    expect(stale.status).toBe(409);
    expect(stale.headers.has("location")).toBe(false);
  });

  it.each([["pin", false], ["unpin", true]] as const)(
    "%s uses the console setter, returns an Undo and refuses when the question moves",
    async (action, wasPinned) => {
      mock.one.mockResolvedValue({ data: { pinned: wasPinned }, error: null });
      const response = await post({ action, questionId, held: [questionId] });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ view, undo: { action, questionId, wasPinned } });
      expect(mock.snapshot).toHaveBeenLastCalledWith({ room, workspace, caller: moderator }, [questionId]);
      expect(mock.eq.mock.calls).toEqual([["room_id", room.id], ["id", questionId], ["status", "approved"]]);
      expect(mock.rpc).toHaveBeenLastCalledWith("set_question_pinned", { ...args, p_pinned: !wasPinned });
      expect((await post({ action, questionId, wasPinned })).status).toBe(409);

      mock.one.mockResolvedValue({ data: { pinned: !wasPinned }, error: null });
      expect((await post({ action, questionId, wasPinned })).status).toBe(200);
      expect(mock.rpc).toHaveBeenLastCalledWith("set_question_pinned", { ...args, p_pinned: wasPinned });

      mock.rpc.mockResolvedValue({ error: { code: "P0002" } });
      expect((await post({ action, questionId, wasPinned })).status).toBe(409);
    },
  );

  it("refuses an unknown question, cross-origin request, unsupported action and oversized body", async () => {
    mock.one.mockResolvedValue({ data: null, error: null });
    expect((await post({ action: "sendBack", questionId })).status).toBe(404);
    expect((await post({ action: "moveToTop", questionId })).status).toBe(400);
    expect((await post({ action: "sendBack", questionId, wasPinned: "yes" })).status).toBe(400);
    expect((await post(" ".repeat(16_385))).status).toBe(413);
    mock.headers.mockResolvedValue(new Headers({ "sec-fetch-site": "cross-site" }));
    expect((await post({ action: "sendBack", questionId })).status).toBe(403);
    expect(mock.rpc).not.toHaveBeenCalled();
  });
});

it("keeps all three labels in the shared vocabulary across both screens", () => {
  const console = readFileSync("src/components/screens/ModeratedQuestions.tsx", "utf8");
  const wall = readFileSync("src/components/screens/PresenterScreen.tsx", "utf8");
  expect(wall).toContain('answered ? "markUnanswered" : "markAnswered"');
  expect(wall).toContain("QUESTION_CONTROLS[action]");
  expect(wall).toContain("QUESTION_CONTROLS.sendBack");
  for (const key of ["markAnswered", "markUnanswered", "sendBack"] as const) {
    expect(console).toContain(`QUESTION_CONTROLS.${key}`);
    expect(console + wall).not.toContain(`"${QUESTION_CONTROLS[key]}"`);
  }
});
