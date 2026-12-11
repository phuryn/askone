import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BRAND_PRESETS, brandCss, brandScale } from "@/lib/brand-scale";
import { darkPalette, lightPalette, systemLightPalette } from "./support/theme-tokens";

// The AskOne mark in the member bar keeps AskOne's colours under an
// organization's palette (owner, 2026-12-08: "AskOne logo in the top left
// corner should be unaffected by the branding").
const kitCss = readFileSync(new URL("../../design/kit.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

describe("the AskOne mark in the member bar", () => {
  it.each([
    ["dark", darkPalette], ["light", lightPalette], ["device light", systemLightPalette],
  ])("copies AskOne's own %s values", (_, palette) => {
    expect(palette["--mark-text"]).toBe(palette["--text"]);
    expect(palette["--mark-accent"]).toBe(palette["--amber"]);
    expect(palette["--mark-accent-text"]).toBe(palette["--amber-text"]);
    expect(palette["--mark-dim"]).toBe(palette["--amber-dim"]);
    expect(palette["--mark-pulse"]).toBe(palette["--amber-pulse"]);
  });

  it.each([...Object.values(BRAND_PRESETS), "#FFD400", "#0A0A0A", "#FAFAFA"])("is never written by the brand stylesheet for %s", colour => {
    expect(brandCss(brandScale(colour))).not.toMatch(/--mark-/);
  });

  it("re-scopes every colour the lamp and the wordmark read", () => {
    const rule = kitCss.match(/\.bar__mark\s*\{([^}]*)\}/)?.[1] ?? "";
    for (const [token, mark] of [
      ["--text", "--mark-text"], ["--amber-text", "--mark-accent-text"], ["--state-live", "--mark-accent"],
      ["--state-off", "--mark-accent"], ["--amber-dim", "--mark-dim"], ["--amber-pulse", "--mark-pulse"],
    ]) expect(rule).toMatch(new RegExp(`${token}:\\s*var\\(${mark}\\)`));
  });

  // The dot is part of the logo (the brand kit draws it in the accent), so
  // neither bar draws it faint: the member bar's lamp keeps the accent with no
  // room live and pulses with one; the public bar's is never live (owner,
  // 2026-12-08: "my logo loses colors", "no logo on the landing page. There's no dot.").
  it.each([["the member bar", /\.bar__mark\s*\{([^}]*)\}/], ["the public bar", /\.lander__mark\s*\{([^}]*)\}/]] as const)(
    "draws the dot in %s in the mark's accent, lit or not", (_, selector) => {
      expect(kitCss.match(selector)?.[1] ?? "").toMatch(/--state-off:\s*var\(--mark-accent\)/);
    });
});
