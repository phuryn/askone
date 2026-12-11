import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ origin: vi.fn(), current: vi.fn(), limit: vi.fn(), from: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/request", () => ({ assertSameOrigin: mock.origin }));
vi.mock("@/lib/rooms", () => ({ currentWorkspace: mock.current }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mock.limit }));
vi.mock("@/lib/db", () => ({ db: () => ({ from: mock.from }) }));
vi.mock("@/lib/env", () => ({ env: () => ({ API_TOKEN_PEPPER: "unit-pepper".repeat(4) }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
import { createToken, loadApiTokens, revokeToken } from "@/app/token-actions";
import { ORGANIZATION_CHANGED_ERROR, ORGANIZATION_CHANGED_LOAD_ERROR, ORGANIZATION_FIELD } from "@/lib/organization-binding";
const workspace = { id: randomUUID(), kind: "organization", clerk_org_id: "org-a" };
const caller = { userId: "user-a", orgId: "org-a", orgRole: "org:admin" };
const insert = vi.fn();
const form = (organization: string | null | File = "org-a") => {
  const value = new FormData();
  value.set("id", randomUUID());
  value.set("name", "FAQ");
  value.set("scopes", "rooms:read");
  value.append("scopes", "rooms:write");
  if (organization !== null) value.set(ORGANIZATION_FIELD, organization);
  return value;
};
beforeEach(() => {
  vi.clearAllMocks(); mock.origin.mockResolvedValue(undefined); mock.limit.mockResolvedValue(null);
  mock.current.mockResolvedValue({ workspace, caller }); mock.from.mockReturnValue({ insert }); insert.mockResolvedValue({ error: null });
});
describe("token management actions", () => {
  it("loads only safe summaries after rechecking token:manage", async () => {
    const summary = { id: randomUUID(), name: "FAQ", kid: "kid-safe", scopes: ["rooms:read"], created_at: "2026-09-20T10:00:00Z", last_used_at: null, revoked_at: null };
    const order = vi.fn().mockResolvedValue({ data: [summary], error: null });
    const is = vi.fn(() => ({ order }));
    const eq = vi.fn(() => ({ is }));
    mock.from.mockReturnValue({ insert, select: () => ({ eq }) });
    expect(await loadApiTokens({ organization: "org-a" })).toEqual({ tokens: [summary], organization: "org-a" });
    expect(mock.origin).not.toHaveBeenCalled();
    expect(mock.limit).not.toHaveBeenCalled();
  });

  it("checks Origin and sign-in first, then organization binding before token:manage", async () => {
    mock.origin.mockRejectedValue(new Error("cross origin"));
    expect((await createToken(form("org-b"))).error).toBeTruthy(); expect(mock.current).not.toHaveBeenCalled();
    mock.origin.mockResolvedValue(undefined);

    mock.current.mockResolvedValueOnce(null);
    expect(await createToken(form("org-b"))).toEqual({ error: "Sign in to manage API tokens.", retryAfter: undefined });

    mock.current.mockResolvedValue({
      workspace: { id: randomUUID(), kind: "organization", clerk_org_id: "org-b" },
      caller: { userId: "user-a", orgId: "org-b", orgRole: "org:moderator" },
    });
    expect(await createToken(form("org-a"))).toEqual({ code: "organization_changed", error: ORGANIZATION_CHANGED_ERROR });
    expect(await revokeToken(form("org-a"))).toEqual({ code: "organization_changed", error: ORGANIZATION_CHANGED_ERROR });
    expect(await loadApiTokens({ organization: "org-a" })).toEqual({ code: "organization_changed", error: ORGANIZATION_CHANGED_LOAD_ERROR });

    for (const identity of [{ ...caller, orgId: "org-b" }, { ...caller, orgRole: "org:moderator" }]) {
      mock.current.mockResolvedValue({ workspace, caller: identity });
      const created = await createToken(form("org-a"));
      const revoked = await revokeToken(form("org-a"));
      const loaded = await loadApiTokens({ organization: "org-a" });
      for (const result of [created, revoked, loaded]) {
        expect(result.error).toBeTruthy();
        expect(result.error).not.toBe(ORGANIZATION_CHANGED_ERROR);
        expect(result.error).not.toBe(ORGANIZATION_CHANGED_LOAD_ERROR);
        expect(result.code).toBeUndefined();
      }
    }
    expect(mock.from).not.toHaveBeenCalled(); expect(mock.limit).not.toHaveBeenCalled();
  });

  it("revokes an active token when the echoed organization matches", async () => {
    const tokenId = randomUUID();
    const maybeSingle = vi.fn().mockResolvedValue({ data: { id: tokenId }, error: null });
    const is = vi.fn().mockResolvedValue({ error: null });
    const update = vi.fn(() => ({ eq: () => ({ eq: () => ({ is }) }) }));
    const select = vi.fn(() => ({ eq: () => ({ eq: () => ({ maybeSingle }) }) }));
    mock.from.mockReturnValue({ insert, select, update });
    const input = new FormData();
    input.set("id", tokenId);
    input.set(ORGANIZATION_FIELD, "org-a");
    expect(await revokeToken(input)).toEqual({ success: "Token revoked." });
    expect(update).toHaveBeenCalledTimes(1);
    expect(mock.limit).toHaveBeenCalledWith(workspace.id, caller.userId, "tokens", 10);
  });

  it("refuses mismatched, missing or malformed organization on load, create and revoke without touching data", async () => {
    const duplicate = form("org-a");
    duplicate.append(ORGANIZATION_FIELD, "org-b");
    const badForms: FormData[] = [
      form("org-b"),
      form(null),
      form(""),
      form(new File(["org-a"], "org.txt")),
      duplicate,
      undefined as unknown as FormData,
    ];
    for (const input of badForms) {
      expect(await createToken(input)).toEqual({ code: "organization_changed", error: ORGANIZATION_CHANGED_ERROR });
      expect(await revokeToken(input)).toEqual({ code: "organization_changed", error: ORGANIZATION_CHANGED_ERROR });
    }
    for (const input of [{ organization: "org-b" }, {}, { organization: "" }, { organization: null }, { organization: 123 }, "org-a", null, undefined]) {
      expect(await loadApiTokens(input)).toEqual({ code: "organization_changed", error: ORGANIZATION_CHANGED_LOAD_ERROR });
    }
    expect(mock.from).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    expect(mock.limit).not.toHaveBeenCalled();
  });
  it("returns plaintext only from mint and stores no secret or Clerk id", async () => {
    const result = await createToken(form());
    expect(result.plaintext).toMatch(/^ask_/);
    const stored = insert.mock.calls[0][0];
    expect(Object.keys(stored).sort()).toEqual(["hash", "id", "kid", "name", "scopes", "workspace_id"]);
    expect(JSON.stringify(stored)).not.toContain(result.plaintext!);
    expect(stored.scopes).toEqual(["rooms:read", "rooms:write"]);
    expect(mock.limit).toHaveBeenCalledWith(workspace.id, caller.userId, "tokens", 10);
  });
  it("refuses unsupported scopes before insert and returns structured throttling", async () => {
    const input = form(); input.append("scopes", "questions:moderate");
    expect((await createToken(input)).error).toBeTruthy(); expect(insert).not.toHaveBeenCalled();
    mock.limit.mockResolvedValue({ error: "Wait", retryAfter: 20 });
    expect(await createToken(form())).toEqual({ error: "Wait", retryAfter: 20 }); expect(insert).not.toHaveBeenCalled();
  });
});
