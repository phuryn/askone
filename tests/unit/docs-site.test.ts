import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Metadata } from "next";
import type { ComponentType } from "react";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { parse } from "postcss";
import { describe, expect, it } from "vitest";

import nextConfig from "../../next.config";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import DocsIndex, { metadata as indexMetadata } from "@/app/docs/page";
import OpenARoom, { metadata as openARoomMetadata } from "@/app/docs/open-a-room/page";
import InviteParticipants, { metadata as inviteMetadata } from "@/app/docs/invite-participants/page";
import PublishASurvey, { metadata as surveyMetadata } from "@/app/docs/publish-a-survey/page";
import Moderation, { metadata as moderationMetadata } from "@/app/docs/moderation/page";
import AnswersByEmail, { metadata as answersMetadata } from "@/app/docs/answers-by-email/page";
import SurveyResults, { metadata as resultsMetadata } from "@/app/docs/survey-results/page";
import CloseARoom, { metadata as closeMetadata } from "@/app/docs/close-a-room/page";
import Branding, { metadata as brandingMetadata } from "@/app/docs/branding/page";
import Mcp, { metadata as mcpMetadata } from "@/app/docs/mcp/page";
import Meet, { metadata as meetMetadata } from "@/app/docs/meet/page";
import Slides, { metadata as slidesMetadata } from "@/app/docs/slides/page";
import Zoom, { metadata as zoomMetadata } from "@/app/docs/zoom/page";
import ChatGPT, { metadata as chatgptMetadata } from "@/app/docs/chatgpt/page";
import Claude, { metadata as claudeMetadata } from "@/app/docs/claude/page";
import { DOCS_GUIDES, DOCS_INDEX, DOCS_INTEGRATIONS, DOCS_SITEMAP_PATHS } from "@/lib/docs";
import { headings, links, markup, source, text } from "./support/docs";

/* The documentation section as a whole: the registry in `src/lib/docs.ts`
 * against the pages that exist, the sitemap, the `/documentation` redirect, the
 * kit rules the guides introduced, and the properties every guide must share
 * (heading order, the way back to the index, links that resolve). Each guide's
 * own facts are pinned in its own `docs-<slug>.test.ts`. */

const GUIDES: Record<string, [ComponentType, Metadata]> = {
  "/docs/open-a-room": [OpenARoom, openARoomMetadata],
  "/docs/invite-participants": [InviteParticipants, inviteMetadata],
  "/docs/publish-a-survey": [PublishASurvey, surveyMetadata],
  "/docs/moderation": [Moderation, moderationMetadata],
  "/docs/answers-by-email": [AnswersByEmail, answersMetadata],
  "/docs/survey-results": [SurveyResults, resultsMetadata],
  "/docs/close-a-room": [CloseARoom, closeMetadata],
  "/docs/branding": [Branding, brandingMetadata],
  "/docs/mcp": [Mcp, mcpMetadata],
  "/docs/meet": [Meet, meetMetadata],
  "/docs/slides": [Slides, slidesMetadata],
  "/docs/zoom": [Zoom, zoomMetadata],
  "/docs/chatgpt": [ChatGPT, chatgptMetadata],
  "/docs/claude": [Claude, claudeMetadata],
};
const REGISTERED = [...DOCS_GUIDES, ...DOCS_INTEGRATIONS];
const APP = join(process.cwd(), "src", "app");
const PRODUCTS: Record<string, string> = {
  "/docs/open-a-room": "/live-qa",
  "/docs/invite-participants": "/live-qa",
  "/docs/publish-a-survey": "/polls",
  "/docs/moderation": "/ai-moderation",
  "/docs/answers-by-email": "/live-qa",
  "/docs/survey-results": "/polls",
  "/docs/close-a-room": "/live-qa",
  "/docs/branding": "/custom-branding",
  "/docs/zoom": "/zoom",
  "/docs/meet": "/google-meet",
  "/docs/slides": "/google-slides",
  "/docs/chatgpt": "/chatgpt",
  "/docs/claude": "/claude",
  "/docs/mcp": "/mcp",
};

/** A route this app serves as a page, read from the filesystem. */
const pageExists = (path: string) => existsSync(join(APP, ...path.split("/").filter(Boolean), "page.tsx"));

describe("the docs registry and the pages agree", () => {
  it("has a page for every registered entry, and an entry for every page under /docs", () => {
    for (const entry of [DOCS_INDEX, ...REGISTERED]) expect(pageExists(entry.href), entry.href).toBe(true);
    const onDisk = readdirSync(join(APP, "docs"), { withFileTypes: true })
      .filter(entry => entry.isDirectory() && existsSync(join(APP, "docs", entry.name, "page.tsx")))
      .map(entry => `/docs/${entry.name}`).sort();
    expect(onDisk).toEqual(REGISTERED.map(entry => entry.href).sort());
  });

  it("gives each guide its registry title, summary and canonical, and no openGraph", () => {
    expect(Object.keys(GUIDES).sort()).toEqual(
      REGISTERED.map(entry => entry.href).sort());
    for (const [entry, meta] of [[DOCS_INDEX, indexMetadata] as const,
      ...REGISTERED.map(entry => [entry, GUIDES[entry.href][1]] as const)]) {
      // The title the tab shows: the layout's template unless the page takes
      // its title whole, and the brand once (L44).
      const shown = typeof meta.title === "string" ? `${meta.title} — AskOne`
        : (meta.title as { absolute: string }).absolute;
      expect([entry.title, `${entry.title} — AskOne`], entry.href).toContain(shown);
      expect(shown.split("AskOne").length - 1, entry.href).toBe(1);
      expect(meta.description, entry.href).toBe(entry.summary);
      expect(meta.alternates?.canonical, entry.href).toBe(entry.href);
      // A page declaring `openGraph` discards its own share image (`AGENTS.md § 1.6`).
      expect(meta.openGraph, entry.href).toBeUndefined();
    }
  });

});

describe("every guide has the same frame", () => {
  it.each(Object.keys(GUIDES))("%s: one h1 with its title, no skipped level, Support last", href => {
    const html = markup(GUIDES[href][0]);
    const levels = headings(html);
    expect(levels[0]).toEqual([1, REGISTERED.find(entry => entry.href === href)!.title]);
    expect(levels.filter(([level]) => level === 1)).toHaveLength(1);
    for (let at = 1; at < levels.length; at += 1) {
      expect(levels[at][0] - levels[at - 1][0], JSON.stringify(levels[at])).toBeLessThanOrEqual(1);
    }
    expect(levels.at(-1)).toEqual([2, "Support"]);
  });

  it.each(Object.keys(GUIDES))("%s: links back to the index and to /support, and every internal link resolves", href => {
    const html = markup(GUIDES[href][0]);
    expect(html).toMatch(/<a href="\/docs">All guides<\/a>/);
    expect(links(html)).toContain("/support");
    const continuation = html.match(/<nav [^>]*aria-label="Continue reading"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
    const index = REGISTERED.findIndex(entry => entry.href === href);
    expect(links(continuation)).toEqual([REGISTERED[index + 1]?.href ?? DOCS_INDEX.href, PRODUCTS[href]]);
    for (const target of links(html).filter(link => link.startsWith("/"))) {
      const path = target.split(/[?#]/)[0];
      expect(pageExists(path), `${href} links to ${target}`).toBe(true);
    }
  });

  it("keeps the existing projector and REST API deep links", () => {
    expect(markup(InviteParticipants)).toContain('id="projector"');
    expect(markup(Mcp)).toContain('id="rest-api"');
  });

  it.each(Object.keys(GUIDES))("%s: never says the AI judges topicality", href => {
    // The one claim AI moderation must never make (`AGENTS.md § 2.6`): it
    // judges civility and good faith, never whether a question is on topic.
    // The disclosure that says so is the one permitted mention.
    const copy = text(markup(GUIDES[href][0])).replace("It never judges whether a question is on topic.", "");
    const claims = copy.split(/(?<=[.!?:;])\s+/).filter(sentence => /\b(?:AI|model)\b/.test(sentence)
      && /\b(?:off[- ]topic|on[- ]topic|topicality|irrelevant|unrelated|relevance)\b/i.test(sentence));
    expect(claims).toEqual([]);
  });

  it("would catch a topicality claim, so the guard above is not vacuous", () => {
    const sample = "AI moderation hides abuse. The AI also rejects off-topic questions.";
    const claims = sample.split(/(?<=[.!?:;])\s+/).filter(sentence => /\b(?:AI|model)\b/.test(sentence)
      && /\b(?:off[- ]topic|on[- ]topic|topicality|irrelevant|unrelated|relevance)\b/i.test(sentence));
    expect(claims).toEqual(["The AI also rejects off-topic questions."]);
  });
});

describe("the sitemap carries the documentation", () => {
  const paths = sitemap().map(entry => new URL(entry.url).pathname);

  it("lists the index, the general guides and all five Works with pages once each", () => {
    expect(paths).toContain("/pricing"); // the real sitemap, not an empty list
    for (const path of [
      "/docs", ...DOCS_GUIDES.map(guide => guide.href),
      "/zoom", "/google-meet", "/google-slides", "/chatgpt", "/claude", "/mcp",
    ]) {
      expect(paths, path).toContain(path);
    }
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths) expect(pageExists(path), path).toBe(true);
    expect(DOCS_SITEMAP_PATHS.every(path => paths.includes(path))).toBe(true);
  });

  it("lists all five integration setup guides and support beside their Works with pages", () => {
    // Held out until L44 for a reason that had expired (`src/lib/docs.ts`);
    // each guide has its own canonical and is indexable (owner, 2026-12-10:
    // "Why integration guides are not in the Sitemap?").
    for (const path of ["/docs/zoom", "/docs/meet", "/docs/slides", "/docs/chatgpt", "/docs/claude", "/docs/mcp", "/support"]) {
      expect(paths, path).toContain(path);
    }
  });

  it("is reachable by crawlers: nothing under /docs is disallowed", () => {
    const { rules } = robots();
    const disallowed = (Array.isArray(rules) ? rules : [rules]).flatMap(rule => [rule.disallow ?? []].flat());
    expect(disallowed.length).toBeGreaterThan(0);
    for (const path of [...paths, ...DOCS_INTEGRATIONS.map(guide => guide.href)]) {
      expect(disallowed.some(prefix => path.startsWith(prefix)), path).toBe(false);
    }
  });
});

describe("/documentation redirects to /docs", () => {
  it("is permanent, for the index and for every guide's path", async () => {
    const redirects = await nextConfig.redirects!();
    const documentation = redirects.filter(rule => rule.source.startsWith("/documentation"));
    expect(documentation).toHaveLength(2);
    for (const rule of documentation) expect(rule).toMatchObject({ permanent: true });

    /** Resolve a request the way Next does: the first rule whose source
     *  matches wins, and `:path*` carries the rest of the path across. */
    const resolve = (pathname: string) => {
      for (const rule of documentation) {
        const params = getPathMatch(rule.source)(pathname);
        if (!params) continue;
        return rule.destination.replace(/\/:path\*$/, params.path ? `/${[params.path].flat().join("/")}` : "");
      }
      return null;
    };
    expect(resolve("/documentation")).toBe("/docs");
    expect(resolve("/documentation/")).toBe("/docs");
    for (const guide of [...DOCS_GUIDES, ...DOCS_INTEGRATIONS]) {
      const target = resolve(guide.href.replace(/^\/docs/, "/documentation"));
      expect(target).toBe(guide.href);
      expect(pageExists(target!)).toBe(true);
    }
    expect(resolve("/docs")).toBeNull();
    expect(resolve("/documentations")).toBeNull();
  });
});

describe("the kit styles every form the guides introduced", () => {
  const kit = parse(source("design/kit.css"));
  const rule = (selector: string) => {
    const found: Record<string, string> = {};
    kit.walkRules(node => {
      if (node.parent?.type !== "root" || (node.selector !== selector && !node.selectors.includes(selector))) return;
      node.walkDecls(declaration => { found[declaration.prop] = declaration.value; });
    });
    return found;
  };

  it("has an h3 below h2 in the same display face", () => {
    // The guides are the first pages with `h3` sections in quantity; without a
    // rule the global reset paints them as body text (the `.prose ol` receipt).
    const h2 = rule(".prose h2");
    const h3 = rule(".prose h3");
    expect(h3["font-family"]).toBe(h2["font-family"]);
    expect(h3["font-size"]).toBe("var(--fs-display-xs)");
    expect(h2["font-size"]).toBe("var(--fs-display-s)");
  });

  it("sets code in the reading face and keeps a code block's lines while still wrapping", () => {
    // No third face (`design/README.md`); `pre-wrap` keeps indentation and
    // line breaks, and still wraps a long command inside a phone's column.
    // Both elements: the reset gives each a monospace stack, and a `pre`
    // left alone is what its `code` inherits whenever the face is unresolved.
    expect(rule(".prose code")["font-family"]).toBe("var(--font-body)");
    const pre = rule(".prose pre");
    expect(pre["font-family"]).toBe("var(--font-body)");
    expect(pre["white-space"]).toBe("pre-wrap");
    expect(pre.background).toBe(rule(".prose__box").background);
    expect(pre["box-shadow"]).toBe(rule(".prose__box")["box-shadow"]);
  });

  it("styles a table as reference: pre's size and line height, the room list's hairline between rows", () => {
    // The REST reference on `/docs/mcp` is the first prose table; without a
    // rule Tailwind's preflight paints it with no padding and no rows. Pinned
    // to its siblings rather than to literals, so a change to one moves both.
    const table = rule(".prose table");
    const pre = rule(".prose pre");
    expect(table["font-size"]).toBe(pre["font-size"]);
    expect(table["line-height"]).toBe(pre["line-height"]);
    expect(table["border-collapse"]).toBe("collapse");
    const cell = rule(".prose th, .prose td");
    expect(cell["border-bottom"]).toBe(rule(".table__head")["border-bottom"]);
    expect(cell["text-align"]).toBe("left");
    expect(cell.padding).toBeDefined();
    expect(rule(".prose th").color).toBe(rule(".prose strong").color);
  });

  it("has call sites: the guides really render h3, pre, code and a table", () => {
    // A rule with no call site is a comment with a test attached (`AGENTS.md § 1.6`).
    const all = Object.values(GUIDES).map(([page]) => markup(page)).join("");
    expect(all).toMatch(/<h3>/);
    expect(all).toMatch(/<pre><code>/);
    expect(all).toMatch(/<code>[^<]+<\/code>/);
    expect(all).toMatch(/<table><thead><tr><th>/);
  });
});

describe("the documentation home", () => {
  const html = markup(DocsIndex);

  it("says what AskOne is in two sentences, then groups Using AskOne and Integrations and API", () => {
    expect(headings(html)).toEqual([[1, "Guides"], [2, "Using AskOne"], [2, "Integrations and API"], [2, "Support"]]);
    const intro = text(html.match(/<\/p><p>([\s\S]*?)<\/p>/)![1]);
    expect(intro.match(/[.!?](?:\s|$)/g)).toHaveLength(2);
    expect(intro).toMatch(/no account and no app/);
  });

  it("links every guide from an icon card in its registry group, with the title and summary", () => {
    for (const [id, entries] of [["using-askone", DOCS_GUIDES], ["integrations-and-api", DOCS_INTEGRATIONS]] as const) {
      const group = html.match(new RegExp(`<section [^>]*aria-labelledby="${id}"[^>]*>([\\s\\S]*?)</section>`))?.[1] ?? "";
      const cards = [...group.matchAll(/<a class="guide-card"[^>]*>[\s\S]*?<\/a>/g)].map(match => match[0]);
      expect(cards.flatMap(links)).toEqual(entries.map(entry => entry.href));
      for (const [index, entry] of entries.entries()) {
        expect(cards[index]).toContain("<svg");
        expect(text(cards[index])).toContain(`${entry.title} ${entry.summary}`.replace(/’/g, "'"));
      }
    }
  });

  it("is reached from the support page", () => {
    expect(source("src/app/support/page.tsx")).toContain('<Link href="/docs">Guides</Link>');
  });
});
