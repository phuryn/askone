import { existsSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Link from "next/link";
import { Foot, FootLink } from "@/components/kit/Foot";
import { publicFooterGroups } from "@/components/kit/public-navigation";
import { Btn } from "@/components/kit";

describe("public footer navigation", () => {
  it("takes every public footer link to a page without a fragment", () => {
    // Product details live on their own pages. This also covers fine-print links.
    const html = renderToStaticMarkup(createElement(Foot, { publicFooter: { demoCode: "ABC123" } }));
    const hrefs = [...html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)].map(([, href]) => href);
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.filter(href => href.includes("#"))).toEqual([]);
  });

  it("renders three headed link lists and offers a demo only when configured", () => {
    const bare = renderToStaticMarkup(createElement(Foot, { publicFooter: {} }));
    const demo = renderToStaticMarkup(createElement(Foot, { publicFooter: { demoCode: "ABC123" } }));
    for (const heading of ["Product", "Works with", "Resources"]) {
      expect(bare).toContain(`<h2 class="foot__head">${heading}</h2><ul role="list">`);
    }
    expect(bare).not.toContain("Try the demo room");
    expect(bare).toContain('href="/claude">Claude</a>');
    expect(bare).toContain('href="/mcp">MCP and API</a>');
    expect(demo).toContain('href="/r/ABC123">Try the demo room</a>');
    for (const html of [bare, demo]) expect(html).toContain('href="/join">Join with a code</a>');
    expect(demo.match(/<li><a /g)).toHaveLength(22);
    const fine = bare.match(/<p class="foot__fine foot__fine--links">([\s\S]*?)<\/p>/)?.[1];
    expect(fine).toMatch(/© .*HURYN.*href="\/terms">Terms of Use.*href="\/privacy">Privacy.*Essential cookies only/);
  });

  it("maps the three columns to the product, integrations and resources pages", () => {
    expect(publicFooterGroups("ABC123").map(group => group.links.map(link => link.href))).toEqual([
      ["/live-qa", "/lean-coffee", "/polls", "/ai-moderation", "/custom-branding", "/pricing", "/r/ABC123", "/join"],
      ["/zoom", "/google-meet", "/google-slides", "/chatgpt", "/claude", "/mcp"],
      ["/docs", "/slido-alternative", "/mentimeter-alternative", "/about", "/brand", "/support", "https://staygreen.io/s/askone", "https://github.com/phuryn/askone"],
    ]);
  });

  it("sends every rendered link to an existing app route or known external destination", () => {
    const html = renderToStaticMarkup(createElement(Foot, { publicFooter: { demoCode: "ABC123" } }));
    const hrefs = [...html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)].map(([, href]) => href);
    const external = hrefs.filter(href => !href.startsWith("/"));
    expect(external).toEqual(["https://staygreen.io/s/askone", "https://github.com/phuryn/askone"]);
    for (const path of hrefs.filter(href => href.startsWith("/"))) {
      expect(path).not.toBe("/");
      const route = path === "/r/ABC123" ? "/r/[code]" : path;
      const file = new URL(`../../src/app${route}/page.tsx`, import.meta.url);
      expect(existsSync(file), path).toBe(true);
    }
  });

  /* Round 1 (`2026-12-07`): a `<Link>` from a Clerk page into `/r/` keeps the
     root layout's `ClerkProvider` on a surface that renders without it. Static
     markup cannot tell a Link from an anchor, so this reads the element type. */
  it("loads a new document for a room page and navigates client-side elsewhere", () => {
    expect(FootLink({ href: "/r/ABC123", label: "Try the demo room" }).type).toBe("a");
    expect(FootLink({ href: "/pricing", label: "Pricing" }).type).toBe(Link);
    expect(Btn({ href: "/r/ABC123", fullLoad: true, children: "Try it" })?.type).toBe("a");
    expect(Btn({ href: "/rooms", children: "Rooms" })?.type).toBe(Link);
  });
});
