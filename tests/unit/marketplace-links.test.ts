import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { ReactNode } from "react";

vi.mock("@/components/screens/PublicLayout", () => ({ PublicLayout: ({ children }: { children: ReactNode }) => children }));
import ZoomPage from "@/app/zoom/page";
import MeetPage from "@/app/google-meet/page";
import SlidesPage from "@/app/google-slides/page";
import ChatGptPage from "@/app/chatgpt/page";
import ClaudePage from "@/app/claude/page";
import McpPage from "@/app/mcp/page";
import DocsIndex from "@/app/docs/page";
import ZoomGuide from "@/app/docs/zoom/page";
import McpGuide from "@/app/docs/mcp/page";
import MeetGuide from "@/app/docs/meet/page";
import ChatGptGuide from "@/app/docs/chatgpt/page";
import ClaudeGuide from "@/app/docs/claude/page";
import { MARKETPLACE_LISTINGS, MCP_DIRECTORY_LISTINGS } from "@/lib/marketplace";

/* The meeting apps' published listings (both live 2026-10-06), the ChatGPT
 * and Claude plugins' listings and the standalone Claude connector's, linked from askone.org so a visitor
 * installs in one click (owner, BACKLOG item 12).
 * The addresses are literals here on purpose: they are the vendors' and
 * cannot be derived, so a listing that moves, or a constant edited by
 * mistake, has to fail somewhere rather than leave dead links. */

const ZOOM = "https://marketplace.zoom.us/apps/TOnSQOElR1GxRR5EBNrOOw";
const MEET = "https://workspace.google.com/marketplace/app/askone/442217458175";
const CHATGPT = "https://chatgpt.com/plugins/plugin_asdk_app_6adb84711a4081919a0fdcb8bc84a4a8";
const CLAUDE_CONNECTOR = "https://claude.ai/directory/connectors/ask-one-live-q-a-and-pools";
const CLAUDE_PLUGIN = "https://claude.ai/plugins/id/plugin_01NaMm3EbqvcEsMat9g2nvDk";

const hrefs = (html: string) => [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map(match => match[1].replace(/&amp;/g, "&"));
const textOf = (html: string, href: string) =>
  [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].filter(([, at]) => at === href).map(([, , inner]) => inner.replace(/<[^>]+>/g, "").trim());

describe("the published marketplace listings", () => {
  it("are the exact addresses the vendors published", () => {
    expect(MARKETPLACE_LISTINGS.zoom.url).toBe(ZOOM);
    expect(MARKETPLACE_LISTINGS.meet.url).toBe(MEET);
    expect(MARKETPLACE_LISTINGS.zoom.marketplace).toBe("Zoom App Marketplace");
    expect(MARKETPLACE_LISTINGS.meet.marketplace).toBe("Google Workspace Marketplace");
    expect(MARKETPLACE_LISTINGS.chatgpt.url).toBe(CHATGPT);
    expect(MARKETPLACE_LISTINGS.chatgpt.marketplace).toBe("ChatGPT plugin directory");
    expect(MARKETPLACE_LISTINGS.claude.url).toBe(CLAUDE_CONNECTOR);
    expect(MARKETPLACE_LISTINGS.claude.marketplace).toBe("Claude connectors directory");
    expect(MARKETPLACE_LISTINGS.claudePlugin.url).toBe(CLAUDE_PLUGIN);
    expect(MARKETPLACE_LISTINGS.claudePlugin.marketplace).toBe("Claude's plugin directory");
  });

  it("are the primary links on their marketing pages", () => {
    // Twice since Phase 015: the product template repeats its primary action in
    // the closing button block (`ProductPage`), as /live-qa repeats Start free.
    for (const [Page, url] of [[ZoomPage, ZOOM], [MeetPage, MEET], [ChatGptPage, CHATGPT], [ClaudePage, CLAUDE_PLUGIN]] as const) {
      const html = renderToStaticMarkup(createElement(Page));
      expect(hrefs(html)[0]).toBe(url);
      expect(hrefs(html).filter(href => href === url)).toHaveLength(2);
      const [hero, closing] = textOf(html, url);
      expect(closing).toBe(hero);
    }
    // The shared Marketplace page still lists Meet as its only supported host.
    expect(hrefs(renderToStaticMarkup(createElement(SlidesPage)))).toEqual(["/docs/slides", "/docs/slides"]);
  });

  it("starts with the setup guide on the MCP page and gives both assistants their own pages", () => {
    const html = renderToStaticMarkup(createElement(McpPage));
    expect(hrefs(html)[0]).toBe("/docs/mcp");
    expect(hrefs(html).at(-1)).toBe("/docs/mcp");
    expect(hrefs(html)).toEqual(expect.arrayContaining(["/claude", "/chatgpt"]));
    expect(hrefs(html)).not.toContain(CLAUDE_CONNECTOR);
    expect(hrefs(html)).not.toContain(CLAUDE_PLUGIN);
    expect(textOf(html, CHATGPT)).toEqual(["Get AskOne for ChatGPT"]);
  });

  it("points Claude users to the dedicated page and setup guide from the existing pages", () => {
    const mcpGuide = renderToStaticMarkup(createElement(McpGuide));
    expect(textOf(mcpGuide, CHATGPT)).toEqual(["AskOne from the ChatGPT plugin directory"]);
    expect(textOf(mcpGuide, "/docs/chatgpt")).toContain("the ChatGPT plugin guide");
    expect(textOf(mcpGuide, "/docs/claude")).toEqual(["the AskOne for Claude guide"]);
    const chatGptGuide = renderToStaticMarkup(createElement(ChatGptGuide));
    expect(textOf(chatGptGuide, "/claude")).toEqual(["AskOne for Claude"]);
    expect(textOf(chatGptGuide, "/docs/claude")).toContain("the Claude plugin setup guide");
    const chatGptPage = renderToStaticMarkup(createElement(ChatGptPage));
    expect(textOf(chatGptPage, "/claude")).toContain("Get AskOne for Claude");
    for (const html of [mcpGuide, chatGptGuide, chatGptPage]) {
      expect(hrefs(html)).not.toContain(CLAUDE_CONNECTOR);
      expect(hrefs(html)).not.toContain(CLAUDE_PLUGIN);
    }
  });

  it("links the marketplace listings and the Claude page and guide from the docs index", () => {
    const html = renderToStaticMarkup(createElement(DocsIndex));
    const integrations = html.slice(html.indexOf('<h2 id="integrations-and-api">'), html.indexOf("<h2>Support</h2>"));
    expect(hrefs(integrations)).toEqual(expect.arrayContaining([ZOOM, MEET, CHATGPT, "/claude", "/docs/claude"]));
    expect(textOf(integrations, ZOOM)).toEqual(["Zoom App Marketplace"]);
    expect(textOf(integrations, MEET)).toEqual(["Google Workspace Marketplace"]);
    expect(textOf(integrations, CHATGPT)).toEqual(["ChatGPT plugin directory"]);
    expect(textOf(integrations, "/claude")).toEqual(["AskOne plugin for Claude"]);
  });

  it("uses the plugin listing for Claude setup and offers the standalone connector separately", () => {
    const html = renderToStaticMarkup(createElement(ClaudeGuide));
    const add = html.match(/<section id="add">([\s\S]*?)<\/section>/)?.[1] ?? "";
    const alternatives = html.match(/<section id="alternatives">([\s\S]*?)<\/section>/)?.[1] ?? "";
    expect(hrefs(add)[0]).toBe(CLAUDE_PLUGIN);
    expect(hrefs(add)).not.toContain(CLAUDE_CONNECTOR);
    expect(hrefs(alternatives)).toContain(CLAUDE_CONNECTOR);
    expect(hrefs(alternatives)).not.toContain(CLAUDE_PLUGIN);
  });

  it("is the Zoom guide's first step for adding the app", () => {
    const html = renderToStaticMarkup(createElement(ZoomGuide));
    const adding = html.slice(html.indexOf("<h2>Adding the app</h2>"), html.indexOf("<h2>Using it during a meeting</h2>"));
    expect(hrefs(adding)).toEqual([ZOOM]);
    expect(textOf(adding, ZOOM)).toEqual(["AskOne on the Zoom App Marketplace"]);
    expect(hrefs(html)).not.toContain(MEET);
  });

  it("is the Meet guide's first step for adding the add-on, and Zoom's listing is nowhere on it", () => {
    const html = renderToStaticMarkup(createElement(MeetGuide));
    const [from, to] = [html.indexOf("<h2>Adding the add-on</h2>"), html.indexOf("<h2>Using it during a call</h2>")];
    expect(from).toBeGreaterThan(0); // both headings exist, so the slice is the section
    expect(to).toBeGreaterThan(from);
    const adding = html.slice(from, to);
    expect(hrefs(adding)).toEqual([MEET]);
    expect(textOf(adding, MEET)).toEqual(["AskOne on the Google Workspace Marketplace"]);
    expect(hrefs(html)).not.toContain(ZOOM);
  });

  it("is the ChatGPT guide's first step for adding the plugin, and neither meeting listing is on it", () => {
    const html = renderToStaticMarkup(createElement(ChatGptGuide));
    const [from, to] = [html.indexOf("<h2>Adding the plugin</h2>"), html.indexOf("<h2>What you can ask for</h2>")];
    expect(from).toBeGreaterThan(0);
    expect(to).toBeGreaterThan(from);
    const adding = html.slice(from, to);
    expect(hrefs(adding)).toEqual([CHATGPT]);
    expect(textOf(adding, CHATGPT)).toEqual(["AskOne in the ChatGPT plugin directory"]);
    expect(hrefs(html)).not.toContain(ZOOM);
    expect(hrefs(html)).not.toContain(MEET);
  });
});

const GLAMA = "https://glama.ai/mcp/servers/phuryn/askone";
const MCP_SO = "https://mcp.so/servers/askone-live-q-a-and-polls";

describe("the MCP directory listings", () => {
  it("links the MCP marketing page to the hosted connector listing and the open-source server's issue tracker", () => {
    const html = renderToStaticMarkup(createElement(McpPage));
    const connector = "https://glama.ai/mcp/connectors/io.github.phuryn/askone";
    expect(hrefs(html)).toContain(connector);
    expect(hrefs(html)).not.toContain(GLAMA);
    expect(textOf(html, "https://github.com/phuryn/askone")).toEqual(["askone-mcp and issues on GitHub"]);
  });

  it("are the exact addresses the directories published", () => {
    expect(MCP_DIRECTORY_LISTINGS.map(listing => listing.url)).toEqual([GLAMA, MCP_SO]);
  });

  it("are linked from the MCP guide's Source and listings, and nowhere else on it", () => {
    const html = renderToStaticMarkup(createElement(McpGuide));
    const listings = html.slice(html.indexOf("<h2>Source and listings</h2>"));
    expect(hrefs(listings)).toEqual(expect.arrayContaining([GLAMA, MCP_SO]));
    expect(textOf(listings, GLAMA)).toEqual(["glama.ai/mcp/servers/phuryn/askone"]);
    for (const url of [GLAMA, MCP_SO]) expect(hrefs(html).filter(href => href === url)).toHaveLength(1);
    // Smithery shut down its accounts and API on 2026-10-31; the listing answers "Not found" (2026-12-12).
    expect(html.toLowerCase()).not.toContain("smithery");
    // The repository is AGPL-3.0 since it became the app's public source (2026-12-11); only the package is MIT.
    expect(listings).toContain("Source code (AGPL-3.0; the <code>askone-mcp</code> server is MIT)");
  });

});
