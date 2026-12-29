import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/webhooks/clerk/route";
import { signed, signingSecret } from "../support/clerk-deletion";

const mock = vi.hoisted(() => ({
  rpc: vi.fn(), getOrganizationMembershipList: vi.fn(), deleteOrganization: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ env: () => ({ CLERK_WEBHOOK_SIGNING_SECRET: process.env.CLERK_WEBHOOK_SIGNING_SECRET }) }));
vi.mock("@/lib/db", () => ({ db: () => mock }));
vi.mock("@clerk/nextjs/server", () => ({ clerkClient: async () => ({ organizations: mock }) }));

const organizationId = "org_123";
const membership = () => signed("organizationMembership.deleted", {
  organization: { id: organizationId, name: "Sensitive name" }, public_user_data: { identifier: "private@example.test" },
});
const deleted = () => signed("organization.deleted", { id: organizationId, deleted: true });
const empty = { totalCount: 0, data: [] };
const member = { totalCount: 1, data: [{ role: "org:moderator" }] };
const sensitive = new Error("Sensitive name private@example.test");

beforeEach(() => {
  vi.stubEnv("CLERK_WEBHOOK_SIGNING_SECRET", signingSecret);
  vi.stubEnv("DEMO_ROOM_CODE", "DEM123");
  vi.spyOn(console, "error").mockImplementation(() => {});
  mock.rpc.mockResolvedValue({ data: "ok", error: null });
  mock.getOrganizationMembershipList.mockResolvedValue(empty);
});
afterEach(() => {
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/Sensitive|private@|whsec_|user_123/);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

function noAccess() {
  expect(mock.rpc).not.toHaveBeenCalled();
  expect(mock.getOrganizationMembershipList).not.toHaveBeenCalled();
  expect(mock.deleteOrganization).not.toHaveBeenCalled();
}

it("refuses even signed requests when disabled and logs the missing setting", async () => {
  vi.stubEnv("CLERK_WEBHOOK_SIGNING_SECRET", "");
  expect((await POST(membership())).status).toBe(503);
  expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/CLERK_WEBHOOK_SIGNING_SECRET/));
  noAccess();
});

it("checks signature, timestamp and size before any read", async () => {
  const bad = membership();
  bad.headers.set("svix-signature", deleted().headers.get("svix-signature")!);
  for (const request of [bad, signed("user.deleted", { id: "user_123", deleted: true }, 600),
    signed("organization.deleted", { id: organizationId, deleted: true, padding: "x".repeat(262144) })]) {
    expect((await POST(request)).status).toBe(400);
  }
  noAccess();
});

it("acknowledges unhandled events and refuses malformed deletion subjects", async () => {
  expect((await POST(signed("organization.created", { id: organizationId }))).status).toBe(204);
  for (const request of [signed("user.deleted", { id: organizationId, deleted: true }),
    signed("organization.deleted", { id: organizationId, deleted: false }),
    signed("organizationMembership.deleted", { id: organizationId }),
    signed("organizationMembership.deleted", { organization: { id: "org_123/other" } })]) {
    expect((await POST(request)).status).toBe(400);
  }
  noAccess();
});

it("passes only the verified subject and trusted demo code, including on replay", async () => {
  const request = deleted();
  for (const delivery of [request.clone(), request, signed("user.deleted", { id: "user_123", deleted: true })]) {
    expect((await POST(delivery)).status).toBe(204);
  }
  expect(mock.rpc.mock.calls).toEqual([
    ...Array(2).fill(["delete_clerk_data", { p_clerk_org_id: organizationId, p_demo_code: "DEM123" }]),
    ["delete_clerk_data", { p_clerk_user_id: "user_123", p_demo_code: "DEM123" }],
  ]);
  expect(mock.getOrganizationMembershipList).not.toHaveBeenCalled();
  expect(mock.deleteOrganization).not.toHaveBeenCalled();
});

it("leaves an organization with any member alone, even without an admin", async () => {
  mock.getOrganizationMembershipList.mockResolvedValue(member);
  expect((await POST(membership())).status).toBe(204);
  expect(mock.getOrganizationMembershipList.mock.calls).toEqual([[{ organizationId, limit: 1 }]]);
  expect(mock.rpc).not.toHaveBeenCalled();
  expect(mock.deleteOrganization).not.toHaveBeenCalled();
});

it("never treats a failed or incomplete membership read as proof of zero", async () => {
  mock.getOrganizationMembershipList.mockRejectedValueOnce(sensitive)
    .mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ totalCount: 0, data: member.data })
    .mockRejectedValueOnce({ status: 404 });
  for (const status of [503, 503, 503, 204]) expect((await POST(membership())).status).toBe(status);
  expect(mock.rpc).not.toHaveBeenCalled();
  expect(mock.deleteOrganization).not.toHaveBeenCalled();
});

it("retries SQL failures, protects the demo and checks membership again after SQL", async () => {
  mock.rpc.mockResolvedValueOnce({ error: sensitive }).mockRejectedValueOnce(sensitive)
    .mockResolvedValueOnce({ data: "demo_protected" });
  for (const status of [503, 503, 204]) expect((await POST(membership())).status).toBe(status);
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining("demo_protected"));
  mock.getOrganizationMembershipList.mockResolvedValueOnce(empty).mockResolvedValueOnce(member);
  expect((await POST(membership())).status).toBe(204);
  expect(mock.deleteOrganization).not.toHaveBeenCalled();
});

it("commits first and acknowledges a Clerk refusal with one operator log", async () => {
  mock.deleteOrganization.mockRejectedValueOnce(sensitive).mockRejectedValueOnce({ status: 404 });
  expect((await POST(membership())).status).toBe(204);
  expect(mock.rpc).toHaveBeenCalledBefore(mock.deleteOrganization);
  expect(mock.deleteOrganization).toHaveBeenCalledWith(organizationId);
  expect((await POST(membership())).status).toBe(204);
  expect(console.error).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
    event: "clerk_organization_cleanup_failed", organizationId,
  }));
});

it("accepts a replay after Clerk removes the organization and a late organization event", async () => {
  const event = membership();
  expect((await POST(event.clone())).status).toBe(204);
  mock.getOrganizationMembershipList.mockRejectedValueOnce({ status: 404 });
  expect((await POST(event)).status).toBe(204);
  expect(mock.rpc).toHaveBeenCalledTimes(1);
  expect((await POST(deleted())).status).toBe(204);
  expect(mock.deleteOrganization).toHaveBeenCalledExactlyOnceWith(organizationId);
  expect(console.error).not.toHaveBeenCalled();
});

it("logs a failed membership recheck after erasure and leaves Clerk alone", async () => {
  mock.getOrganizationMembershipList.mockResolvedValueOnce(empty).mockRejectedValueOnce(sensitive);
  expect((await POST(membership())).status).toBe(204);
  expect(mock.rpc).toHaveBeenCalledTimes(1);
  expect(mock.deleteOrganization).not.toHaveBeenCalled();
  expect(console.error).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
    event: "clerk_organization_cleanup_failed", organizationId,
  }));
});
