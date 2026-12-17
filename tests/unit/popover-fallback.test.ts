import { readFileSync, readdirSync } from "node:fs";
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

  it("hides the logo popover, the desktop panels and their triggers, and the wall's More", () => {
    const [selectors, declaration] = fallback.split("{");
    expect(selectors.split(",").map(selector => selector.trim())).toEqual([
      ".overlay--logo", ".overlay--nav-panel", ".site-nav__group",
      ".projector__tools [popovertarget]", ".projector__tools .overlay--popover",
    ]);
    expect(declaration.trim()).toBe("display: none;");
  });

  it("gives :popover-open rules of their own, so a browser without popovers keeps the rest", () => {
    // A selector list, or :has(), that names :popover-open is dropped whole where it
    // cannot be parsed: the presenter's wall lost its hover reveal (round 37 #1).
    const preludes = [...kitCss.matchAll(/([^{}@;]+)\{/g)].map(match => match[1].trim())
      .filter(prelude => prelude.includes(":popover-open") && !prelude.startsWith("@"));
    expect(preludes.length).toBeGreaterThan(0);
    expect(preludes.filter(prelude => prelude.includes(","))).toEqual([]);
  });

  it("lays out open dialogs with a rule browsers can parse without :popover-open", () => {
    expect(kitCss).toMatch(/^\.overlay--dialog\[open\]\s*\{[^}]*display:\s*flex\b[^}]*\}/m);
  });
});

// Script that names :popover-open throws where the browser cannot parse it, so
// the presenter's wall and console failed to mount in Safari 16 (round 36 #1).
// Every script that names it also tests for the Popover API.
const sources = readdirSync(new URL("../../src", import.meta.url), { recursive: true, encoding: "utf8" })
  .filter(file => /\.tsx?$/.test(file))
  .map(file => ({ file, text: readFileSync(new URL(`../../src/${file.replaceAll("\\", "/")}`, import.meta.url), "utf8") }));

describe("script selectors where the browser has no popovers", () => {
  const naming = sources.filter(({ text }) => text.includes(":popover-open"));

  it("finds the scripts that name :popover-open, so the check below is not vacuous", () => {
    expect(naming.length).toBeGreaterThan(0);
  });

  it("tests for the Popover API in each of them", () => {
    const unguarded = naming
      .filter(({ text }) => !/CSS\.supports\("selector\(:popover-open\)"\)|typeof [\w.?]*\.?hidePopover !== "function"|typeof [\w.?]*hidePopover === "function"/.test(text))
      .map(({ file }) => file);
    expect(unguarded).toEqual([]);
  });
});
