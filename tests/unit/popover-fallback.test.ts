import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// In a browser without the Popover API (Safari before 17) a [popover] is an
// ordinary box. The logo's closed menu is hidden there, because it would sit
// beside the logo on every page (review gk-r1 #2). The desktop panels and their
// triggers also hide. The phone dialog still opens. A More menu stays drawn as
// the only way to its actions, such as a closed room's Export (review gk-r2 #2).
const kitCss = readFileSync(new URL("../../design/kit.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

describe("popovers where the browser has none", () => {
  const fallback = kitCss.match(/@supports not selector\(:popover-open\)\s*\{([\s\S]*?)\}\s*\}/)?.[1] ?? "";

  it("finds the fallback block, so the checks below are not vacuous", () => {
    expect(fallback).not.toBe("");
  });

  it("hides the logo popover and desktop panels and their triggers", () => {
    const [selectors, declaration] = fallback.split("{");
    expect(selectors.split(",").map(selector => selector.trim())).toEqual([
      ".overlay--logo", ".overlay--nav-panel", ".site-nav__group",
    ]);
    expect(declaration.trim()).toBe("display: none;");
  });

  it("lays out open dialogs with a rule browsers can parse without :popover-open", () => {
    expect(kitCss).toMatch(/^\.overlay--dialog\[open\]\s*\{[^}]*display:\s*flex\b[^}]*\}/m);
  });
});
