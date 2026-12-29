import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-contract";
// Real MCP/auth policy and SDK adapter; fake signature verifier, Clerk
// memberships, database/workspace lookup and host tools. No provider traffic.
const mock = vi.hoisted(() => ({ verify: vi.fn(), members: vi.fn(), token: vi.fn(), limit: vi.fn(),
  workspace: vi.fn(), createWorkspace: vi.fn(), winner: vi.fn(), rpc: vi.fn(), rooms: vi.fn(), open: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({ verifyToken: mock.verify,
  clerkClient: async () => ({ jwks: { getJwks: async () => ({ keys: [{ kid: "ins_test" }] }) }, organizations: { getOrganizationMembershipList: mock.members } }) }));
vi.mock("@/lib/env", () => ({ env: () => ({ APP_URL: "https://askone.example",
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from("clerk.example$").toString("base64")}`, CLERK_SECRET_KEY: "sk_test_fake",
  API_TOKEN_PEPPER: "unit-test-pepper" }) }));
vi.mock("@/lib/session", () => ({ currentCaller: vi.fn(), currentEntitlements: vi.fn() }));
vi.mock("@/lib/api-tokens", () => ({ requireApiToken: mock.token }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mock.limit }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: (name: string, args: unknown) => {
  if (name === "log_mcp_call") return Promise.resolve({ error: null });
  if (name === "create_organization_workspace") return mock.createWorkspace(args);
  return mock.rpc(name, args);
}, from: (table: string) => {
  expect(table).toBe("workspaces");
  const query = { select: vi.fn(() => query), eq: vi.fn(() => query), maybeSingle: mock.workspace,
    single: mock.winner };
  return query;
} }) }));
vi.mock("@/lib/host-api", () => ({ apiRooms: mock.rooms, apiRoomQa: vi.fn(), apiSurveyResults: vi.fn(),
  apiCreateRoom: vi.fn(), apiCreateSurvey: vi.fn(), apiCloseRoom: vi.fn(), apiOpenRoom: mock.open,
  apiCloseSurvey: vi.fn(), apiModerateQuestion: vi.fn(), apiAnswerQuestion: vi.fn() }));
import { mcpPost } from "@/lib/mcp-server";
import { authenticateMcpCaller, requireMcpHostPrincipal } from "@/lib/mcp-auth";
import type { SeenCaller } from "@/lib/mcp-call-log";
import { GET, OPTIONS } from "@/app/api/mcp/route";

const now = () => Math.floor(Date.now() / 1000);
const workspace = { id: "workspace-a", kind: "organization", clerk_org_id: "org_a" };
const claims = () => ({ sub: "user_admin", client_id: "client_a", org_id: "org_a", iss: "https://clerk.example",
  aud: "https://askone.example/api/mcp", exp: now() + 86400, scope: "openid profile email user:org:read" });
// JWT-shaped with a kid Clerk's (mocked) key list knows: the verifier gates on it.
const FAKE_JWT = `${Buffer.from(JSON.stringify({ alg: "RS256", typ: "at+jwt", kid: "ins_test" })).toString("base64url")}.e30.sig`;
const initParams = { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } };
function request(token: string | null = FAKE_JWT, method = "tools/call", params: unknown = { name: "list_rooms", arguments: {} }) {
  return new Request("https://askone.example/api/mcp", { method: "POST", headers: {
    "Content-Type": "application/json", Accept: "application/json, text/event-stream",
    ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
  }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
}
async function hostPrincipal(req: Request, seen?: SeenCaller) {
  const caller = await authenticateMcpCaller(req, undefined, seen);
  return requireMcpHostPrincipal(caller, undefined, seen);
}
beforeEach(() => {
  vi.resetAllMocks();
  mock.verify.mockResolvedValue(claims());
  mock.members.mockResolvedValue({ data: [{ role: "org:admin", organization: { id: "org_a" }, publicUserData: { userId: "user_admin" } }] });
  mock.workspace.mockResolvedValue({ data: workspace, error: null });
  mock.rpc.mockResolvedValue({ data: 0, error: null });
  mock.limit.mockResolvedValue(null);
  mock.rooms.mockResolvedValue({ rooms: [], next_cursor: null });
});

describe("MCP OAuth authorization", () => {
  it("spends exactly one admission before parsing every authenticated POST", async () => {
    const badHeader = request();
    badHeader.headers.set("content-type", "text/plain");
    const cases = [badHeader, new Request(request(), { body: "{" }), new Request(request(), { body: "[]" }),
      request(FAKE_JWT, "tools/call", {}), request(FAKE_JWT, "tools/list"),
      request(FAKE_JWT, "tools/call", { name: "unknown" }),
      request(FAKE_JWT, "tools/call", { name: "ask_question", arguments: {} }), request()];
    for (const req of cases) {
      mock.rpc.mockClear();
      await mcpPost(req);
      expect(mock.rpc.mock.calls.filter(([name]) => name === "consume_mcp_oauth_admission")).toHaveLength(1);
    }
    mock.rpc.mockResolvedValue({ data: 17, error: null });
    const refused = new Request(request(), { body: "{" });
    expect((await mcpPost(refused)).status).toBe(429);
    expect(refused.bodyUsed).toBe(false);
  });
  it("admits a first host tool call when the organization has no AskOne workspace", async () => {
    mock.workspace.mockResolvedValue({ data: null, error: null });
    mock.createWorkspace.mockResolvedValue({ data: workspace, error: null });
    const seen = vi.fn();
    expect(await hostPrincipal(request(), seen)).toMatchObject({ workspaceId: workspace.id });
    expect(mock.createWorkspace).toHaveBeenCalledWith({
      p_org_id: "org_a", p_origin: "mcp_oauth", p_utm_source: "", p_utm_medium: "",
      p_utm_campaign: "", p_referrer_domain: "", p_landing_path: "",
    });
    expect(seen).toHaveBeenNthCalledWith(1, expect.objectContaining({ workspaceId: null, userId: "user_admin" }));
    expect(seen).toHaveBeenNthCalledWith(2, expect.objectContaining({ workspaceId: workspace.id, userId: "user_admin", orgId: "org_a" }));
    const [verify, seenIdentity, admit, membership, lookup, insert, seenWorkspace, hostLimit] = [
      mock.verify.mock.invocationCallOrder[0], seen.mock.invocationCallOrder[0], mock.rpc.mock.invocationCallOrder[0],
      mock.members.mock.invocationCallOrder[0], mock.workspace.mock.invocationCallOrder[0], mock.createWorkspace.mock.invocationCallOrder[0],
      seen.mock.invocationCallOrder[1], mock.limit.mock.invocationCallOrder[0],
    ];
    const order = [verify, admit, seenIdentity, membership, lookup, insert, seenWorkspace, hostLimit];
    expect(order).toEqual(order.toSorted((a, b) => a - b));
  });
  it("uses the unique-index winner when two first requests try to create the workspace", async () => {
    mock.workspace.mockResolvedValue({ data: null, error: null });
    mock.createWorkspace.mockResolvedValueOnce({ data: workspace, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: "23505" } });
    mock.winner.mockResolvedValue({ data: workspace, error: null });
    const results = await Promise.all([hostPrincipal(request()), hostPrincipal(request())]);
    expect(results.map(result => result.workspaceId)).toEqual([workspace.id, workspace.id]);
    expect(mock.createWorkspace).toHaveBeenCalledTimes(2);
    expect(mock.winner).toHaveBeenCalledTimes(1);
  });
  it("admits an admin to exactly the selected organization with both API scopes", async () => {
    expect(await hostPrincipal(request())).toEqual({ workspaceId: "workspace-a",
      tokenId: JSON.stringify(["oauth", "client_a", "user_admin"]), scopes: ["rooms:read", "rooms:write"] });
    expect(mock.members).toHaveBeenCalledWith({ organizationId: "org_a", userId: ["user_admin"], limit: 1 });
    expect(mock.verify).toHaveBeenCalledWith(FAKE_JWT, { secretKey: "sk_test_fake", audience: "https://askone.example/api/mcp",
      headerType: ["at+jwt", "application/at+jwt"], clockSkewInMs: 5000 });
    expect(mock.limit).toHaveBeenCalledWith("workspace-a", JSON.stringify(["oauth", "client_a", "user_admin"]), "host-api", 60);
    const response = await mcpPost(request(FAKE_JWT, "initialize", initParams));
    expect(response.status).toBe(200);
    expect((await response.json()).result.instructions).toMatch(/OAuth.*API token/);
  });
  it.each(["org:moderator", "org:member", "org:unknown", null])("refuses non-admin membership %s with a clear 403", async role => {
    mock.members.mockResolvedValue({ data: role ? [{ role, organization: { id: "org_a" }, publicUserData: { userId: "user_admin" } }] : [] });
    const response = await mcpPost(request());
    expect(response.status).toBe(403);
    expect((await response.json()).error).toMatchObject({ code: "admin_required", message: expect.stringContaining("not an administrator") });
    expect(mock.rpc).toHaveBeenCalledWith("consume_mcp_oauth_admission", { p_actor_hash: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(mock.limit).not.toHaveBeenCalled();
    expect(mock.workspace).not.toHaveBeenCalled();
    expect(mock.createWorkspace).not.toHaveBeenCalled();
  });
  it("keeps a stale token from logging raw IDs again after account or organization deletion", async () => {
    mock.members.mockResolvedValue({ data: [] });
    const seen = vi.fn();
    await expect(hostPrincipal(request(), seen)).rejects.toMatchObject({ status: 403 });
    expect(seen).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ identityOnly: true, orgId: null }));
  });
  it("does not accept membership returned for another user or organization", async () => {
    for (const row of [{ role: "org:admin", organization: { id: "org_b" }, publicUserData: { userId: "user_admin" } },
      { role: "org:admin", organization: { id: "org_a" }, publicUserData: { userId: "user_other" } }]) {
      mock.members.mockResolvedValue({ data: [row] });
      expect((await mcpPost(request())).status).toBe(403);
    }
    expect(mock.createWorkspace).not.toHaveBeenCalled();
  });
  it("refuses a verified token without org_id or its organization scope", async () => {
    mock.verify.mockResolvedValue({ ...claims(), org_id: undefined });
    let response = await mcpPost(request());
    expect(response.status).toBe(403); expect((await response.json()).error.code).toBe("organization_required");
    mock.verify.mockResolvedValue({ ...claims(), scope: "openid" });
    response = await mcpPost(request());
    expect(response.status).toBe(403); expect((await response.json()).error.code).toBe("insufficient_scope");
    expect(mock.members).not.toHaveBeenCalled();
    expect(mock.rpc).toHaveBeenCalledTimes(2);
  });
  it("refuses non-organization and foreign workspaces without replacing them", async () => {
    for (const data of [{ id: "x", kind: "zoom", clerk_org_id: "org_a" },
      { id: "x", kind: "organization", clerk_org_id: "org_b" }]) {
      mock.workspace.mockResolvedValue({ data, error: null });
      const response = await mcpPost(request());
      expect(response.status).toBe(403); expect((await response.json()).error.code).toBe("organization_not_found");
    }
    expect(mock.limit).not.toHaveBeenCalled();
    expect(mock.createWorkspace).not.toHaveBeenCalled();
  });
  it("rechecks removal/demotion on every request and fails closed on Clerk outages", async () => {
    expect((await mcpPost(request())).status).toBe(200);
    mock.members.mockResolvedValue({ data: [] });
    expect((await mcpPost(request())).status).toBe(403);
    mock.members.mockRejectedValue({ status: 404 });
    expect((await mcpPost(request())).status).toBe(403);
    mock.members.mockRejectedValue({ status: 503 });
    mock.workspace.mockClear();
    const response = await mcpPost(request());
    expect(response.status).toBe(503);
    expect((await response.json()).error).toMatchObject({ code: "authorization_unavailable", message: expect.stringContaining("Try again") });
    expect(mock.workspace).not.toHaveBeenCalled();
    expect(mock.createWorkspace).not.toHaveBeenCalled();
    mock.members.mockRejectedValue(new DOMException("timeout", "TimeoutError"));
    expect((await mcpPost(request())).status).toBe(503);
    expect(mock.workspace).not.toHaveBeenCalled();
  });
  it.each(["expired", "invalid", "wrong issuer", "missing client"])("challenges %s tokens", async kind => {
    if (kind === "invalid") mock.verify.mockRejectedValue({ reason: "token-invalid-signature" });
    else mock.verify.mockResolvedValue({ ...claims(), ...(kind === "expired" ? { exp: now() - 1 } :
      kind === "wrong issuer" ? { iss: "https://other.clerk.example" } : { client_id: undefined }) });
    const response = await mcpPost(request());
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toBe('Bearer resource_metadata="https://askone.example/.well-known/oauth-protected-resource/api/mcp", error="invalid_token"');
    expect(mock.members).not.toHaveBeenCalled();
  });
  it.each(["jwk-remote-failed-to-load", "jwk-remote-invalid", "jwk-remote-missing", "jwk-failed-to-resolve", "secret-key-invalid"])("returns retryable 503 for verification infrastructure failure %s", async reason => {
    mock.verify.mockRejectedValue({ reason });
    const response = await mcpPost(request());
    expect(response.status).toBe(503); expect((await response.json()).error.code).toBe("authorization_unavailable");
    expect(response.headers.get("WWW-Authenticate")).toBeNull(); expect(mock.members).not.toHaveBeenCalled();
  });
  it("returns 503 for network failure, but 401 for invalid type/expiry/audience/signature", async () => {
    mock.verify.mockRejectedValue(new TypeError("fetch failed"));
    expect((await mcpPost(request())).status).toBe(503);
    for (const reason of ["token-invalid", "token-expired", "token-verification-failed", "token-invalid-signature", "jwk-kid-mismatch"]) {
      mock.verify.mockRejectedValue({ reason });
      const response = await mcpPost(request());
      expect(response.status).toBe(401); expect((await response.json()).error.code).toBe("invalid_token");
      expect(response.headers.get("WWW-Authenticate")).toContain('error="invalid_token"');
    }
  });
  it("discovers OAuth without credentials and never reads browser cookies", async () => {
    const req = request(null); req.headers.set("Cookie", "__session=browser; askone_zoom_host=host");
    const response = await mcpPost(req);
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toBe('Bearer resource_metadata="https://askone.example/.well-known/oauth-protected-resource/api/mcp"');
    expect(mock.verify).not.toHaveBeenCalled();
  });
  it.each([GET, OPTIONS])("challenges unauthenticated probes and runs no tools", async route => {
    const probe = new Request("https://askone.example/api/mcp", { headers: { Cookie: "__session=ignored", Origin: "https://other.example" } });
    const response = await route(probe);
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toBe((await mcpPost(request(null))).headers.get("WWW-Authenticate"));
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(mock.rooms).not.toHaveBeenCalled(); expect(mock.open).not.toHaveBeenCalled();
    const admitted = await route(new Request(probe, { headers: { Authorization: `Bearer ${FAKE_JWT}` } }));
    expect(admitted.status).toBe(405); expect(admitted.headers.get("Allow")).toBe("POST");
  });
  it("rate limits refused members before another live membership lookup", async () => {
    mock.members.mockResolvedValue({ data: [{ role: "org:member", organization: { id: "org_a" }, publicUserData: { userId: "user_admin" } }] });
    expect((await mcpPost(request())).status).toBe(403);
    expect(mock.members).toHaveBeenCalledTimes(1);
    expect(mock.rpc.mock.invocationCallOrder[0]).toBeLessThan(mock.members.mock.invocationCallOrder[0]);
    mock.rpc.mockResolvedValue({ data: 23, error: null });
    const response = await mcpPost(request());
    expect(response.status).toBe(429); expect(response.headers.get("Retry-After")).toBe("23");
    expect(mock.members).toHaveBeenCalledTimes(1);
  });
  it("routes existing ask_ tokens unchanged, including malformed/revoked refusals", async () => {
    const principal = { workspaceId: "api", tokenId: "token", scopes: ["rooms:read"] };
    mock.token.mockResolvedValue(principal);
    const req = request("ask_existing");
    expect(await hostPrincipal(req)).toBe(principal); expect(mock.token).toHaveBeenCalledWith(req, undefined);
    mock.token.mockRejectedValue(new ApiError(401, "invalid_token", "A valid API token is required."));
    const response = await mcpPost(req);
    expect(response.status).toBe(401); expect(response.headers.get("WWW-Authenticate")).toContain('error="invalid_token"');
    // The handler hands the token path the usage log's observer; nothing else changes.
    expect(mock.token).toHaveBeenLastCalledWith(req, expect.any(Function));
    expect(mock.verify).not.toHaveBeenCalled(); expect(mock.members).not.toHaveBeenCalled();
  });
  it("uses scp when the installed SDK's alternate scope claim is present", async () => {
    mock.verify.mockResolvedValue({ ...claims(), scope: undefined, scp: ["user:org:read"] });
    expect((await mcpPost(request())).status).toBe(200);
  });
  it("returns the bucket delay and separates client/user pairs", async () => {
    mock.limit.mockResolvedValue({ retryAfter: 17, error: "wait" });
    const response = await mcpPost(request());
    expect(response.status).toBe(429); expect(response.headers.get("Retry-After")).toBe("17");
    mock.limit.mockResolvedValue(null);
    mock.verify.mockResolvedValue({ ...claims(), client_id: "client_b" });
    await mcpPost(request());
    expect(mock.limit.mock.calls.at(-1)?.[1]).toBe(JSON.stringify(["oauth", "client_b", "user_admin"]));
  });
  it("keys admission on the user alone across organizations and registered clients", async () => {
    // DCR is open: a refused member who registers another client must not get
    // another 60 membership lookups a minute.
    mock.members.mockResolvedValue({ data: [] });
    for (const [client_id, org_id] of [["client_a", "org_a"], ["client_b", "org_a"], ["client_b", "org_b"]]) {
      mock.verify.mockResolvedValue({ ...claims(), client_id, org_id });
      expect((await mcpPost(request())).status).toBe(403);
    }
    const keys = mock.rpc.mock.calls.map(([, args]) => args.p_actor_hash);
    expect(keys).toEqual(Array(3).fill(keys[0]));
    mock.verify.mockResolvedValue({ ...claims(), sub: "user_other" });
    expect((await mcpPost(request())).status).toBe(403);
    expect(mock.rpc.mock.calls.at(-1)?.[1].p_actor_hash).not.toBe(keys[0]);
  });
  it.each([
    [{}, [], true],
    [{ cursor: "abc" }, [], false],
    [{}, [{ code: "ABC123" }], false],
  ])("keeps the list payload unchanged with arguments %j and rooms %j", async (args, rooms, note) => {
    const page = { rooms, next_cursor: null };
    mock.rooms.mockResolvedValue(page);
    const response = await mcpPost(request(FAKE_JWT, "tools/call", { name: "list_rooms", arguments: args }));
    const { result } = await response.json();
    expect(result.structuredContent).toEqual(page);
    expect(result.content).toEqual([
      { type: "text", text: JSON.stringify(page) },
      ...(note ? [{ type: "text", text: "No rooms yet. Ask me to create one for your next session." }] : []),
    ]);
  });
});
