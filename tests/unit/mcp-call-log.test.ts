import { describe, expect, it, vi } from "vitest";

// Pure parts of the usage log: no database (the rpc spy proves none is
// reached), no request scope, so Next's real `after()` throws exactly as it
// does when a test calls a route handler directly.
const rpc = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc }) }));
vi.mock("@/lib/env", () => ({ env: () => ({ API_TOKEN_PEPPER: "unit-pepper-".repeat(4), APP_URL: "https://askone.test" }) }));
import { ApiError, apiFailure, apiMethodNotAllowed, responseOutcome } from "@/lib/api-contract";
import { McpCall, mcpCallActor, mcpCallLogStats, recordMcpCall } from "@/lib/mcp-call-log";
import { rpcError } from "@/lib/mcp-server";

const request = (headers: Record<string, string> = {}) => new Request("https://askone.test/api/mcp", { method: "POST", headers });

describe("the usage log never touches the reply", () => {
  it.each(["host_mcp", "rest_api"] as const)("counts a %s 429 without queuing a row or reporting caller data", async source => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const before = mcpCallLogStats.scheduled + mcpCallLogStats.unscheduled;
    try {
      const count = mcpCallLogStats.rateLimited[source];
      const req = request({ authorization: "Bearer private", "user-agent": "private", "x-forwarded-for": "192.0.2.1" });
      await recordMcpCall(source, req, call => {
        call.seen({ auth: "api_token", workspaceId: "private", tokenId: "private" });
        return apiFailure(new ApiError(429, "rate_limited", "Too many", 9));
      });
      expect(mcpCallLogStats.rateLimited[source]).toBe(count + 1);
      expect(mcpCallLogStats.scheduled + mcpCallLogStats.unscheduled).toBe(before);
      expect(warn.mock.calls).toEqual([[JSON.stringify({ event: "mcp_rate_limited", source, status: 429 })]]);
    } finally { warn.mockRestore(); }
  });
  it("counts a credential-less refusal without scheduling a database write", async () => {
    const before = mcpCallLogStats.unscheduled + mcpCallLogStats.scheduled;
    const counts = mcpCallLogStats.unidentifiedByStatus.host_mcp;
    const refused = counts.get(401) ?? 0;
    const reply = apiFailure(new ApiError(401, "invalid_token", "Sign in."));
    expect(await recordMcpCall("host_mcp", request(), () => reply)).toBe(reply);
    expect(mcpCallLogStats.unscheduled + mcpCallLogStats.scheduled).toBe(before);
    expect(counts.get(401)).toBe(refused + 1);
  });

  it("returns the handler's own response and, outside a request scope, skips the write without throwing", async () => {
    const before = mcpCallLogStats.unscheduled;
    const reply = new Response("{}", { status: 201 });
    expect(await recordMcpCall("host_mcp", request(), call => {
      call.seen({ auth: "api_token", workspaceId: "workspace", tokenId: "token" });
      return reply;
    })).toBe(reply);
    expect(mcpCallLogStats.unscheduled).toBe(before + 1);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("still logs, then rethrows, a handler that throws", async () => {
    const before = mcpCallLogStats.unscheduled;
    await expect(recordMcpCall("rest_api", request(), call => {
      call.seen({ auth: "api_token", workspaceId: "workspace", tokenId: "token" });
      throw new Error("boom");
    })).rejects.toThrow("boom");
    expect(mcpCallLogStats.unscheduled).toBe(before + 1);
  });
});

describe("outcomes come from the builders that made the reply", () => {
  it("names API failures by their code and JSON-RPC refusals by their meaning", () => {
    expect(responseOutcome(apiFailure(new ApiError(429, "rate_limited", "Slow down.")))).toBe("rate_limited");
    expect(responseOutcome(apiFailure(new Error("x")))).toBe("internal_error");
    expect(responseOutcome(apiMethodNotAllowed("POST"))).toBe("method_not_allowed");
    expect([["Parse error", -32700], ["Invalid Request", -32600], ["Method not found", -32601], ["Invalid params", -32602],
      ["Unknown tool", -32602], ["Invalid tool arguments", -32602]].map(([message, code]) => responseOutcome(rpcError(1, code as number, message as string))))
      .toEqual(["parse_error", "invalid_request", "method_not_found", "invalid_params", "unknown_tool", "invalid_tool_arguments"]);
  });

  it("leaves the reply's bytes and headers as they were: the outcome is not a header", async () => {
    const response = apiMethodNotAllowed("POST");
    expect([...response.headers.keys()].sort()).toEqual(["allow", "cache-control", "content-type", "x-content-type-options"]);
    expect(await response.json()).toEqual({ error: { code: "method_not_allowed", message: "Use POST for this endpoint." } });
  });
});

describe("what a call records about its caller", () => {
  it("keeps the client label clean and bounded, and lets an OAuth client id outrank initialize's self-description", () => {
    const call = new McpCall("host_mcp", request({ "User-Agent": `askone-mcp/1.2.3 ${"x".repeat(400)}` }));
    expect(call.client).toHaveLength(200);
    expect(call.client!.startsWith("askone-mcp/1.2.3 ")).toBe(true);
    call.clientInfo("inspector\u0007", "1.0");
    expect(call.client).toBe("inspector /1.0");
    call.seen({ auth: "oauth", userId: "user_1", clientId: "https://claude.ai/oauth/client.json", orgId: "org_1", workspaceId: null });
    call.clientInfo("other", "2.0");
    expect(call.client).toBe("https://claude.ai/oauth/client.json");
    expect(call).toMatchObject({ auth: "oauth", clerkUserId: "user_1", clerkOrgId: "org_1" });
  });

  it("hashes OAuth and ChatGPT users under their own label, never to the raw value or the workspace's own hash", () => {
    const pepper = "unit-pepper-".repeat(4);
    const oauth = mcpCallActor("oauth", "user_1", pepper);
    expect(oauth).toMatch(/^[0-9a-f]{64}$/);
    expect(mcpCallActor("chatgpt", "user_1", pepper)).not.toBe(oauth);
    expect(mcpCallActor("oauth", "user_1", `${pepper}x`)).not.toBe(oauth);
  });

  it("keeps participant and discovery calls free of Clerk IDs and workspace attribution", () => {
    const call = new McpCall("host_mcp", request());
    call.seen({ auth: "oauth", userId: "user_1", orgId: "org_1", clientId: "client_1", workspaceId: null, identityOnly: true });
    expect(call).toMatchObject({ auth: "oauth", clerkUserId: null, clerkOrgId: null, workspaceId: null });
    call.seen({ auth: "api_token", workspaceId: "workspace", tokenId: "token" });
    call.participant();
    expect(call).toMatchObject({ auth: "api_token", clerkUserId: null, clerkOrgId: null, workspaceId: null });
  });
});
