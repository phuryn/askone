import { describe, expect, it } from "vitest";
import { isSameOrigin } from "@/lib/origin";

/* `AGENTS.md § 1.2` — the Origin check on every mutation. What this pins: the
   default is refusal. */

describe("the origin check", () => {
  it("allows a request from the host it was served on", () => {
    expect(isSameOrigin("https://one.com", "https://one.com")).toBe(true);
    expect(isSameOrigin("http://localhost:3000", "http://localhost:3000")).toBe(true);
  });

  it("refuses another site, a lookalike, and a missing header when no fetch metadata arrives", () => {
    for (const origin of ["https://evil.example", "https://one.com.evil.example", "https://one.com:8443", "http://one.com", null, "not a url"]) {
      expect(isSameOrigin(origin, "https://one.com"), String(origin)).toBe(false);
    }
  });

  /* The header sets a real browser sends (`saas-authorization` skill,
     threat-model.md § The origin check). A form post from an `/embed` page,
     served with `Referrer-Policy: no-referrer`, carries `Origin: null` and
     `Sec-Fetch-Site: same-origin`: the 2026-10-03 outage refused exactly that. */
  it("requires same-origin fetch metadata for an opaque Origin and checks both when available", () => {
    const expected = "https://one.com";
    expect(isSameOrigin("null", expected, "same-origin")).toBe(true);
    expect(isSameOrigin(null, expected, "same-origin")).toBe(true);
    expect(isSameOrigin("http://one.com", expected, "same-origin")).toBe(false);
    expect(isSameOrigin("null", expected, "cross-site")).toBe(false);
    expect(isSameOrigin(expected, expected, "same-origin")).toBe(true);
    for (const site of ["cross-site", "same-site", "none", ""]) expect(isSameOrigin(expected, expected, site)).toBe(false);
  });
});
