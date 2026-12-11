import { readFileSync } from "node:fs";
import { parse, type Rule } from "postcss";
import { expect, it } from "vitest";

// CSS intent only: real alignment, wrapping and the accessibility tree are
// checked by the browser helper reused by E2E and the capture specs.
const kit = parse(readFileSync(new URL("../../design/kit.css", import.meta.url), "utf8"));
function rules(selector: string) {
  const found: Rule[] = [];
  kit.walkRules(rule => { if (rule.selectors.includes(selector)) found.push(rule); });
  return found;
}
function properties(rule: Rule) {
  return Object.fromEntries(rule.nodes.filter(node => node.type === "decl").map(node => [node.prop, node.value]));
}

it("keeps counts off the paint of slim comparison bars and reserves an unbroken numeric column", () => {
  const count = properties(rules(".survey__count")[0]);
  expect(count).toMatchObject({ flex: "0 0 10ch", "text-align": "right", "white-space": "nowrap",
    "font-family": "var(--font-body)", "font-variant-numeric": "tabular-nums" });
  for (const rule of rules(".survey__count")) {
    expect(Object.keys(properties(rule))).not.toEqual(expect.arrayContaining(["background"]));
    expect(Object.keys(properties(rule))).not.toEqual(expect.arrayContaining(["background-color"]));
    expect(Object.keys(properties(rule))).not.toEqual(expect.arrayContaining(["padding"]));
  }
  expect(properties(rules(".survey__bar")[0])).toMatchObject({ height: "var(--s-3)", "min-width": "0" });
  expect(properties(rules(".survey--large .survey__bar")[0])).toMatchObject({ height: "var(--s-5)" });
});

it("uses the same compact count column for phones and their Branding specimens", () => {
  const phoneVotes = rules(".survey:not(.survey--large) .survey__votes");
  expect(phoneVotes).toHaveLength(1);
  expect(properties(phoneVotes[0])).toMatchObject({ display: "none" });
  const media = phoneVotes[0].parent;
  expect(media?.type === "atrule" && media.name === "media" && media.params).toBe("(max-width: 720px)");
  const phoneCount = properties(rules(".survey:not(.survey--large) .survey__count")[0]);
  expect(phoneCount).toMatchObject({ "flex-basis": "var(--survey-count-compact)" });
  expect(properties(rules(".brand-preview .survey:not(.survey--large) .survey__count")[0])).toEqual(phoneCount);
  expect(properties(rules(".brand-preview .survey:not(.survey--large) .survey__votes")[0])).toEqual(properties(phoneVotes[0]));
});

it("scales the projector's results and summary for a phone viewport", () => {
  for (const selector of [".survey--large .survey__count", ".survey--large .survey__summary"]) {
    const sizes = rules(selector).filter(rule => properties(rule)["font-size"]);
    expect(sizes).toHaveLength(2);
    expect(properties(sizes[0])["font-size"]).toBe("var(--fs-display-m)");
    expect(sizes[0].parent?.type).toBe("root");
    expect(properties(sizes[1])["font-size"]).toBe("var(--fs-display-xs)");
    const media = sizes[1].parent;
    expect(media?.type === "atrule" && media.name === "media" && media.params).toBe("(max-width: 720px)");
  }
});
