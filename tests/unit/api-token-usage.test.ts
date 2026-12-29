import { afterEach, expect, it, vi } from "vitest";
import { newApiToken } from "@/lib/api-token-crypto";
import { requireApiToken } from "@/lib/api-tokens";

const mocks = vi.hoisted(() => ({ from: vi.fn(), limit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: () => ({ from: mocks.from }) }));
vi.mock("@/lib/env", () => ({ env: () => ({ API_TOKEN_PEPPER: "test" }) }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.limit }));
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

it.each([null, 59_999, 60_000, 61_000])("checks access and rate before touching a token last used %s ms ago", async age => {
  vi.useFakeTimers();
  const token = newApiToken("org", "test");
  const data = { id: "token", workspace_id: "org", scopes: ["rooms:read"], revoked_at: null, hash: token.hash,
    last_used_at: age === null ? null : new Date(Date.now() - age).toISOString() };
  const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    maybeSingle: async () => ({ data, error: null }), update: vi.fn().mockReturnThis(), or: vi.fn().mockResolvedValue({ error: null }) };
  mocks.from.mockReturnValue(query);
  const request = new Request("https://askone.test", { headers: { authorization: "Bearer " + token.plaintext } });
  await expect(requireApiToken(request)).resolves.toMatchObject({ tokenId: data.id });
  expect(mocks.limit).toHaveBeenCalledExactlyOnceWith("org", "token", "host-api", 60);
  expect(query.select).toHaveBeenCalledWith(expect.stringContaining("last_used_at"));
  if (age !== null && age < 60_000) expect(query.update).not.toHaveBeenCalled();
  else {
    expect(query.is).toHaveBeenCalledWith("revoked_at", null);
    expect(query.or).toHaveBeenCalledWith("last_used_at.is.null,last_used_at.lt." + new Date(Date.now() - 60_000).toISOString());
  }
  data.hash = "0".repeat(64);
  await expect(requireApiToken(request)).rejects.toMatchObject({ status: 401 });
  expect(mocks.limit).toHaveBeenCalledOnce();
});
