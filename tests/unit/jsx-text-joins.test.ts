import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/* JSX drops a line break between text and an inline element: `<strong>Approve</strong>`
   at the end of one line and `or <strong>Hide</strong>` on the next render
   "Approveor Hide". Five such joins reached readers, four in the Zoom and Slides
   guides and one on /privacy ("passes it toTypeSafe"); a newcomer read them in the
   Phase 015 walkthrough (`2026-12-09`). Close the line with `{" "}` instead. */

const INLINE = "(?:strong|Link|a|code|em|b|span|abbr|kbd|FootLink)";
const ELEMENT_ENDS = new RegExp(`</${INLINE}>$`);
const TEXT_STARTS = /^[A-Za-z0-9(“"'‘]/;
const TEXT_ENDS = /[A-Za-z0-9,;:)”’]$/;
const ELEMENT_STARTS = new RegExp(`^<${INLINE}[ >]`);
const CODE_LINE = /^(import|\/\/|\*|const|export|return|\{|<)|[=<>{}]$/;

const ROOT = join(__dirname, "..", "..");
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith(".tsx") ? [path] : [];
  });
}

function joinedLines(text: string): number[] {
  const lines = text.split("\n");
  const hits: number[] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const a = lines[i].trimEnd();
    const b = lines[i + 1].trim();
    if (!a.trim() || !b) continue;
    if (ELEMENT_ENDS.test(a) && TEXT_STARTS.test(b)) hits.push(i + 1);
    else if (TEXT_ENDS.test(a) && ELEMENT_STARTS.test(b) && !CODE_LINE.test(a.trim())) hits.push(i + 1);
  }
  return hits;
}

describe("JSX text keeps its spaces across line breaks", () => {
  it("catches both directions of the join", () => {
    expect(joinedLines("  with <strong>Approve</strong>\n  or <strong>Hide</strong>.")).toEqual([1]);
    expect(joinedLines("  which passes it to\n  <strong>TypeSafe</strong> for")).toEqual([1]);
    expect(joinedLines("  with <strong>Approve</strong>{\" \"}\n  or <strong>Hide</strong>.")).toEqual([]);
  });

  it("finds no joined words in source", () => {
    const hits = sources(join(ROOT, "src")).flatMap(path => {
      const file = relative(ROOT, path).split("\\").join("/");
      return joinedLines(readFileSync(path, "utf8")).map(line => `${file}:${line}`);
    });
    expect(hits).toEqual([]);
  });
});
