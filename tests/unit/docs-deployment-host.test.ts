import type { ComponentType } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { markup, text } from "./support/docs";

/* The guides print the deployment's own host, from `APP_URL`, wherever a
 * reader types or reads an address, so the hosted development site
 * (`preview.example.test`, `2026-12-04`) never sends a reader to production. */

const PAGES = ["invite-participants", "open-a-room", "zoom", "meet", "chatgpt", "mcp"];
/** `askone.org` as a host of its own: not the tail of `preview.example.test`, and
 *  not the company's contact address in the legal footer, which is right on
 *  every deployment. */
const PRODUCTION_HOST = /(?<![\w.@-])askone\.org/;

afterEach(() => vi.unstubAllEnvs());

describe("the guides on the hosted development site", () => {
  it.each(PAGES)("/docs/%s names that site, never production", async (page) => {
    vi.resetModules();
    vi.stubEnv("APP_URL", "https://preview.example.test");
    const { default: Page } = await import(`@/app/docs/${page}/page`) as { default: ComponentType };
    const guide = text(markup(Page));
    expect(guide).toContain("preview.example.test");
    expect(guide.match(PRODUCTION_HOST)?.[0]).toBeUndefined();
  });

  it("prints production's host in production", async () => {
    vi.resetModules();
    vi.stubEnv("APP_URL", "https://askone.org/");
    const { default: Page } = await import("@/app/docs/invite-participants/page");
    const guide = text(markup(Page));
    expect(guide).toContain("Every room's link is askone.org/r/ followed by its join code");
    expect(guide).toContain("people go to askone.org/join and enter the six characters");
    expect(guide).not.toContain("preview.example.test");
  });
});
