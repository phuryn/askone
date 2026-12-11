import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  origin: vi.fn(), resolve: vi.fn(), caller: vi.fn(), limit: vi.fn(), rpc: vi.fn(), revalidate: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/request", () => ({ assertSameOrigin: mocks.origin }));
vi.mock("@/lib/rooms", () => ({ resolveRoom: mocks.resolve }));
vi.mock("@/lib/session", () => ({ currentCaller: mocks.caller }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.limit }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: mocks.rpc }) }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("not-found"); },
  redirect: (path: string) => { throw new Error(`redirect ${path}`); },
}));

import { deleteAiRejectedQuestions, deleteQuestion } from "@/app/actions";

const room = { id: "00000000-0000-4000-8000-000000000001", code: "ABC123" };
const questionId = "00000000-0000-4000-8000-000000000002";
const workspace = { id: "workspace-a", kind: "organization", clerk_org_id: "org-a" };
const moderator = { userId: "user-mod", orgId: "org-a", orgRole: "org:moderator" };
const args = { p_room_id: room.id, p_workspace_id: workspace.id };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.resolve.mockResolvedValue({ room, workspace });
  mocks.caller.mockResolvedValue(moderator);
});

describe.each([
  { rpc: "delete_question", run: () => deleteQuestion(room.code, questionId), args: { ...args, p_question_id: questionId }, count: 1 },
  { rpc: "delete_ai_rejected_questions", run: () => deleteAiRejectedQuestions(room.code), args, count: 52 },
])("$rpc action", ({ rpc, run, args, count }) => {
  it.each(["org:moderator", "org:admin"])("passes scoped IDs and returns the database count for %s", async orgRole => {
    mocks.caller.mockResolvedValue({ ...moderator, orgRole });
    mocks.rpc.mockResolvedValue({ data: count, error: null });
    await expect(run()).resolves.toEqual({ ok: true, deleted: count });
    expect(mocks.origin).toHaveBeenCalledOnce();
    expect(mocks.limit).toHaveBeenCalledExactlyOnceWith(workspace.id, moderator.userId, "moderate", 120);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith(rpc, args);
    expect(mocks.revalidate.mock.calls.flat()).toEqual(["/rooms", "/rooms/ABC123", "/r/ABC123", "/r/ABC123/projector"]);
  });

  it("reports zero when the database had nothing eligible to delete", async () => {
    mocks.rpc.mockResolvedValue({ data: 0, error: null });
    await expect(run()).resolves.toEqual({ ok: true, deleted: 0 });
  });

  it.each([
    { ...moderator, orgId: "org-b" },
    { ...moderator, orgRole: "org:member" },
  ])("refuses a session without access before the rate bucket or delete", async caller => {
    mocks.caller.mockResolvedValue(caller);
    await expect(run()).rejects.toThrow("not-found");
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("refuses anonymous host workspaces even with a member session", async () => {
    mocks.resolve.mockResolvedValue({ room, workspace: { ...workspace, kind: "zoom", clerk_org_id: null } });
    await expect(run()).rejects.toThrow("not-found");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("redirects a lapsed session to sign-in", async () => {
    mocks.caller.mockResolvedValue(null);
    await expect(run()).rejects.toThrow("redirect /sign-in");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("shares the moderation limit and missing-room response", async () => {
    mocks.limit.mockResolvedValueOnce({ error: "Wait", retryAfter: 3 });
    await expect(run()).resolves.toEqual({ error: "Wait", retryAfter: 3 });
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "PT404" } });
    await expect(run()).rejects.toThrow("not-found");
  });

  it("takes the exclusive room lock before touching questions", () => {
    const migration = readFileSync("supabase/migrations/20261210100000_delete_moderated_questions.sql", "utf8");
    const body = migration.split(`create function public.${rpc}(`)[1].split("end; $$;")[0];
    expect(body).toMatch(/from public\.rooms[\s\S]*for update of r;[\s\S]*delete from public\.questions/);
  });
});
