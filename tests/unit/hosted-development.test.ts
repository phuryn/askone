import { afterEach, describe, expect, it, vi } from "vitest";
import nextConfig from "../../next.config";

/* The hosted development site (`APP_ENVIRONMENT=development`, owner
   `2026-12-04`) is a public copy of the product on development data. Every page
   of it carries noindex; production, which leaves the variable empty, keeps
   noindex only where it always had it (rooms and embeds). */

async function robotsTagFor(path: string): Promise<string[]> {
  const rules = await nextConfig.headers!();
  const matches = (source: string) => new RegExp(`^${source.replace(":path*", ".*")}$`).test(path);
  return rules.filter(rule => matches(rule.source))
    .flatMap(rule => rule.headers.filter(header => header.key === "X-Robots-Tag").map(header => header.value));
}

afterEach(() => vi.unstubAllEnvs());

it("gives self-hosted HTTPS routes a site-wide HSTS policy and leaves it to the Netlify edge there", async () => {
  vi.stubEnv("APP_URL", "https://questions.example.test");
  vi.stubEnv("NETLIFY", "");
  expect((await nextConfig.headers!()).find(rule => rule.source === "/:path*")?.headers)
    .toContainEqual({ key: "Strict-Transport-Security", value: "max-age=31536000" });
  vi.stubEnv("NETLIFY", "true");
  expect((await nextConfig.headers!()).flatMap(rule => rule.headers.map(header => header.key)))
    .not.toContain("Strict-Transport-Security");
});

it.each(["deploy-preview", "branch-deploy", "production"])("passes only the Netlify preview or branch origin into the %s build", async context => {
  vi.stubEnv("NETLIFY", "true");
  vi.stubEnv("CONTEXT", context);
  vi.stubEnv("DEPLOY_PRIME_URL", "https://preview--askone.netlify.app");
  vi.resetModules();
  const { default: config } = await import("../../next.config");
  expect(config.env?.NETLIFY).toBe("true");
  expect(config.env?.DEPLOY_PRIME_URL).toBe(context === "production" ? "" : "https://preview--askone.netlify.app");
});

describe("the hosted development deployment", () => {
  it("asks crawlers not to index any page", async () => {
    vi.stubEnv("APP_ENVIRONMENT", "development");
    for (const path of ["/", "/pricing", "/rooms", "/docs/mcp"]) expect(await robotsTagFor(path), path).toContain("noindex, nofollow");
  });

  it("leaves production's landing and pricing indexable", async () => {
    vi.stubEnv("APP_ENVIRONMENT", "");
    expect(await robotsTagFor("/")).toEqual([]);
    expect(await robotsTagFor("/pricing")).toEqual([]);
    expect(await robotsTagFor("/r/ABC123")).toContain("noindex, nofollow");
  });
});
