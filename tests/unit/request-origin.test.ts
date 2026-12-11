import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertSameOrigin, CrossOrigin, requestOrigin } from "@/lib/request";

const state = vi.hoisted(() => ({ appUrl: "https://askone.org", headers: new Headers() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => state.headers }));
vi.mock("@/lib/env", () => ({ env: () => ({ APP_URL: state.appUrl, DEPLOY_PRIME_URL: process.env.DEPLOY_PRIME_URL }) }));

beforeEach(() => {
  state.appUrl = "https://askone.org";
  state.headers = new Headers();
  vi.stubEnv("DEPLOY_PRIME_URL", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("public join links and browser mutations", () => {
  it.each([
    ["https://askone.org", "", "https://askone.org"],
    ["https://questions.example.test", "", "https://questions.example.test"],
    ["https://askone.org", "https://deploy-preview.example.test", "https://deploy-preview.example.test"],
    ["http://localhost:3101", "", "http://localhost:3101"],
  ])("uses the configured address for %s (deploy origin %s)", async (appUrl, deployUrl, expected) => {
    state.appUrl = appUrl;
    vi.stubEnv("DEPLOY_PRIME_URL", deployUrl);
    state.headers = new Headers({ host: "backend.example.test", "x-forwarded-proto": "http" });
    expect(`${await requestOrigin()}/r/ABC123`).toBe(`${expected}/r/ABC123`);
    state.headers = new Headers({ host: new URL(expected).host, origin: expected });
    await expect(assertSameOrigin()).resolves.toBeUndefined();
  });

  it("checks the scheme when a browser sends a concrete Origin", async () => {
    state.headers = new Headers({ host: "askone.org", origin: "http://askone.org" });
    await expect(assertSameOrigin()).rejects.toBeInstanceOf(CrossOrigin);
  });

  it("keeps the transport-host check for a concrete Origin even with fetch metadata", async () => {
    state.headers = new Headers({ host: "askone.org", "x-forwarded-host": "backend.example.test",
      origin: "https://askone.org", "sec-fetch-site": "same-origin" });
    await expect(assertSameOrigin()).rejects.toBeInstanceOf(CrossOrigin);
  });
});
