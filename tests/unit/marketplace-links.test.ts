import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { ReactNode } from "react";

vi.mock("@/components/screens/PublicLayout", () => ({ PublicLayout: ({ children }: { children: ReactNode }) => children }));
import ZoomPage from "@/app/zoom/page";
import MeetPage from "@/app/google-meet/page";
import SlidesPage from "@/app/google-slides/page";
import ChatGptPage from "@/app/chatgpt/page";
import McpPage from "@/app/mcp/page";
import DocsIndex from "@/app/docs/page";
import ZoomGuide from "@/app/docs/zoom/page";
import McpGuide from "@/app/docs/mcp/page";
import MeetGuide from "@/app/docs/meet/page";
import ChatGptGuide from "@/app/docs/chatgpt/page";
import { MARKETPLACE_LISTINGS, MCP_DIRECTORY_LISTINGS } from "@/lib/marketplace";

/* The meeting apps' published listings (both live 2026-10-06), the ChatGPT
 * plugin's (published by 2026-11-09) and the Claude connector's (published
 * 2026-12-10), linked from askone.org so a visitor
 * installs in one click (owner, BACKLOG item 12).
 * The addresses are literals here on purpose: they are the vendors' and
 * cannot be derived, so a listing that moves, or a constant edited by
 * mistake, has to fail somewhere rather than leave dead links. */

const ZOOM = "https://marketplace.zoom.us/apps/TOnSQOElR1GxRR5EBNrOOw";
const MEET = "https://workspace.google.com/marketplace/app/askone/442217458175";
const CHATGPT = "https://chatgpt.com/plugins/plugin_asdk_app_6adb84711a4081919a0fdcb8bc84a4a8";
const CLAUDE = "https://claude.ai/directory/connectors/ask-one-live-q-a-and-pools";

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
    expect(MARKETPLACE_LISTINGS.claude.url).toBe(CLAUDE);
    expect(MARKETPLACE_LISTINGS.claude.marketplace).toBe("Claude connectors directory");
  });

  it("are linked from the marketing page for each confirmed install surface", () => {
    // Twice since Phase 015: the product template repeats its primary action in
    // the closing button block (`ProductPage`), as /live-qa repeats Start free.
    for (const [Page, url] of [[ZoomPage, ZOOM], [MeetPage, MEET], [ChatGptPage, CHATGPT], [McpPage, CLAUDE]] as const) {
      const html = renderToStaticMarkup(createElement(Page));
      expect(hrefs(html).filter(href => href === url)).toHaveLength(2);
      const [hero, closing] = textOf(html, url);
      expect(closing).toBe(hero);
    }
    // The shared Marketplace page still lists Meet as its only supported host.
    expect(hrefs(renderToStaticMarkup(createElement(SlidesPage)))).toEqual(["/docs/slides", "/docs/slides"]);
  });

  it("puts both assistants' listings first on the agents page, Claude's as the primary action", () => {
    // ChatGPT's plugin is its own surface, but a visitor comparing assistants
    // starts here (owner, 2026-12-10: "Obviously we need to list ChatGPT
    // connector on the page too"). The closing block repeats only the primary.
    const html = renderToStaticMarkup(createElement(McpPage));
    expect(hrefs(html).slice(0, 3)).toEqual([CLAUDE, CHATGPT, "/docs/mcp"]);
    expect(textOf(html, CHATGPT)).toEqual(["Get AskOne for ChatGPT"]);
  });

  it("send each assistant's visitors to the other's listing from its page and guide", () => {
    // Both apps link both assistants (owner, 2026-12-10: "What about docs and
    // other subsites?"). Each page keeps its own listing as its action.
    const mcpGuide = renderToStaticMarkup(createElement(McpGuide));
    expect(textOf(mcpGuide, CHATGPT)).toEqual(["AskOne from the ChatGPT plugin directory"]);
    expect(textOf(mcpGuide, "/docs/chatgpt")).toContain("the ChatGPT plugin guide");
    const chatGptGuide = renderToStaticMarkup(createElement(ChatGptGuide));
    expect(textOf(chatGptGuide, CLAUDE)).toEqual(["AskOne from the Claude connectors directory"]);
    expect(textOf(chatGptGuide, "/docs/mcp")).toContain("the MCP server guide");
    const chatGptPage = renderToStaticMarkup(createElement(ChatGptPage));
    expect(textOf(chatGptPage, "/mcp")).toContain("Get AskOne for Claude");
    expect(hrefs(chatGptPage)).not.toContain(CLAUDE);
  });

  it("are all linked from the docs index, under Integrations", () => {
    const html = renderToStaticMarkup(createElement(DocsIndex));
    const integrations = html.slice(html.indexOf('<h2 id="integrations-and-api">'), html.indexOf("<h2>Support</h2>"));
    expect(hrefs(integrations)).toEqual(expect.arrayContaining([ZOOM, MEET, CHATGPT, CLAUDE]));
    expect(textOf(integrations, ZOOM)).toEqual(["Zoom App Marketplace"]);
    expect(textOf(integrations, MEET)).toEqual(["Google Workspace Marketplace"]);
    expect(textOf(integrations, CHATGPT)).toEqual(["ChatGPT plugin directory"]);
    expect(textOf(integrations, CLAUDE)).toEqual(["Claude connectors directory"]);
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

  it("puts the Claude listing first in the MCP guide's sign-in, once", () => {
    const html = renderToStaticMarkup(createElement(McpGuide));
    const from = html.indexOf('<section id="sign-in">');
    expect(from).toBeGreaterThan(0);
    const signIn = html.slice(from, html.indexOf("</section>", from));
    expect(hrefs(signIn)[0]).toBe(CLAUDE);
    expect(textOf(signIn, CLAUDE)).toEqual(["AskOne from the Claude connectors directory"]);
    expect(hrefs(html).filter(href => href === CLAUDE)).toHaveLength(1);
  });
});
