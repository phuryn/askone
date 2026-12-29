import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { expect, it } from "vitest";

it("uses a document POST for the host handoff and keeps client navigation inside embeds", () => {
  expect(readFileSync("src/app/h/page.tsx", "utf8")).toContain('<form method="post" action="/h/open">');
  const crossings: string[] = [];
  for (const entry of readdirSync("src", { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.tsx?$/.test(entry.name)) continue;
    const path = relative("src", join(entry.parentPath, entry.name)).split(sep).join("/");
    // Both panels are mounted only under /embed/[vendor].
    if (path.startsWith("app/embed/") || ["components/screens/ZoomHostPanel.tsx", "components/screens/EmbedSession.tsx"].includes(path)) continue;
    const source = readFileSync(join("src", path), "utf8");
    if (/(?:router\.(?:push|replace)\(|(?<!\.)redirect\(|<(?:Link|Btn)\b)[^;>]*?\/embed\//s.test(source)) crossings.push(path);
  }
  expect(crossings).toEqual([]);
});

it("keeps the query-string Keep exchange retired", () => {
  expect(existsSync("src/app/keep/receive/route.ts")).toBe(false);
});

it("requires explicit proxy approval before rendering the Clarity tag", () => {
  expect(readFileSync("src/app/layout.tsx", "utf8"))
    .toContain('{!embed && requestHeaders.get(FOLLOW_PRIVACY_HEADER) === "0" && <Clarity');
});
