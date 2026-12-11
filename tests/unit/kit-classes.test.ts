import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/* Every class a component names has a rule in the kit. Phase 015's stage 2
   replaced stage 1's `.shot__meeting`, `.shot__chat` and `.shot__slide` rules
   with its own picture classes while stage 3, built in parallel, still used
   them; the merge kept the deletion without a conflict, and the Meet, Slides,
   ChatGPT and MCP guides lost their picture layouts (Phase 015 close,
   `2026-12-09`). No test failed, because an unstyled class renders. This scans
   the static class names in source, so a class whose rule is gone fails. */

/** Classes kept as hooks with no rule of their own, each with its reason. */
const HOOKS: Record<string, string> = {
  "survey--folded": "marks the Report's collapsible survey card; the card's look is `.survey` and `.survey__line`",
  "table__stat-value": "wraps a table cell's number beside its visually hidden label",
  "shot__integration-layout--slides": "names the Google Slides layout of the shared integration picture grid",
};

const ROOT = join(__dirname, "..", "..");
function files(dir: string, test: RegExp): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path, test);
    return test.test(name) ? [path] : [];
  });
}

describe("every class named in a component has a kit rule", () => {
  const css = [...files(join(ROOT, "design"), /\.css$/), ...files(join(ROOT, "src"), /\.css$/)]
    .map(path => readFileSync(path, "utf8")).join("\n");
  const defined = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(match => match[1]));
  const used = new Map<string, string>();
  for (const path of files(join(ROOT, "src"), /\.tsx$/)) {
    const file = relative(ROOT, path).split("\\").join("/");
    for (const match of readFileSync(path, "utf8").matchAll(/className="([^"]+)"/g)) {
      for (const name of match[1].split(/\s+/)) {
        if (/^[a-z][a-z0-9_-]*$/.test(name) && !used.has(name)) used.set(name, file);
      }
    }
  }

  it("finds the classes it scans", () => {
    expect(used.size).toBeGreaterThan(100);
    expect(used.has("shot__wall")).toBe(true);
  });

  it("has no class without a rule, except the listed hooks", () => {
    const missing = [...used].filter(([name]) => !defined.has(name) && !(name in HOOKS))
      .map(([name, file]) => `${name} (${file})`);
    expect(missing).toEqual([]);
  });

  it("lists only hooks that are still used and still have no rule", () => {
    expect(Object.keys(HOOKS).filter(name => !used.has(name) || defined.has(name))).toEqual([]);
  });
});
