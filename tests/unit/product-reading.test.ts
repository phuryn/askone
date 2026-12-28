import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { parse } from "postcss";
import LiveQaPage, { metadata as liveQaMetadata } from "@/app/live-qa/page";
import { metadata as brandMetadata } from "@/app/brand/page";
import OpenARoomPage from "@/app/docs/open-a-room/page";
import sitemap from "@/app/sitemap";
import { ProductShot } from "@/components/screens/ProductShot";
import { PERMISSIONS_BY_ROLE } from "@/lib/authz";
import { CODE_ALPHABET, CODE_LENGTH } from "@/lib/room-code";
import { SAMPLE_ROOM, sampleJoinUrl } from "@/lib/shot-samples";
import { siteHost } from "@/lib/site-url";
import { headings, links, markup, source, text } from "./support/docs";

vi.mock("@/components/screens/PublicLayout", () => ({ PublicLayout: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/lib/limits", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/limits")>(), MAX_QUESTION: 271 }));
vi.mock("@/lib/plan", async importOriginal => {
  const plan = await importOriginal<typeof import("@/lib/plan")>();
  return { ...plan, FREE: { ...plan.FREE, participantCap: 211 }, PREMIUM: { ...plan.PREMIUM, participantCap: 3200 } };
});

describe("public pictures", () => {
  it.each(["phone", "window", "wall", "meeting", "zoom-wall", "meet-stage", "meet-host", "anonymous-host", "chat", "mcp-transcript",
    "slide", "join-wall", "join-code", "report", "rooms", "create", "prepared"] as const)(
    "%s is an inert, captioned picture with no outline or navigation",
    scene => {
      const html = renderToStaticMarkup(createElement(ProductShot, { scene }));
      const stage = html.match(/<div class="shot__stage"([^>]*)>/)?.[1];
      expect(stage).toContain('inert=""');
      expect(stage).toContain('aria-hidden="true"');
      expect(html).toMatch(/<figcaption[^>]*>Example \S[^<]+<\/figcaption><\/figure>$/);
      expect(html).not.toMatch(/<(?:h[1-6]|a|form|img|iframe|script|audio|video|header|footer|nav|main|aside|section)\b/);
      expect(html).not.toMatch(/role="(?:main|banner|contentinfo|navigation|complementary|region|search)"/);
      expect([...html.matchAll(/<button\b[^>]*>/g)].every(([tag]) => tag.includes('type="button"'))).toBe(true);
    },
  );

  it("pauses the lamp and suppresses pointers and selection in pictures", () => {
    const rules = parse(source("design/kit.css"));
    const found = new Map<string, string>();
    rules.walkRules(rule => {
      if ([".shot__stage", ".shot__stage .lamp--live"].includes(rule.selector)) {
        rule.walkDecls(declaration => { found.set(declaration.prop, declaration.value); });
      }
    });
    expect(found.get("animation")).toBe("none");
    expect(found.get("pointer-events")).toBe("none");
    expect(found.get("user-select")).toBe("none");
  });

  // The address in a picture is this site's own, like the guides' text: `example.com` read as another product.
  it("uses distinct sample codes that cannot resolve to a room on this site's own join address", () => {
    const codes = [SAMPLE_ROOM.code, SAMPLE_ROOM.upcoming.code];
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) {
      const url = new URL(sampleJoinUrl(code));
      expect(url.host).toBe(siteHost());
      expect(url.pathname).toBe(`/r/${code}`);
      // The shape of a real code (the rooms table's check), so a picture teaches
      // the right one, with a character the generator has never issued.
      expect(code).toMatch(new RegExp(`^[A-Z0-9]{${CODE_LENGTH}}$`));
      expect(code).not.toMatch(new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`));
    }
  });
});

describe("the first product page and guide on the reading kit", () => {
  it("links to Answers by email from Live Q&A", () => {
    expect(links(markup(LiveQaPage))).toContain("/docs/answers-by-email");
  });

  it("explains the opening plan's limit beside the Live Q&A capacities", () => {
    const paragraphs = [...markup(LiveQaPage).matchAll(/<p\b[^>]*>(.*?)<\/p>/gs)].map(match => text(match[1]));
    const capacity = paragraphs.find(copy => /211 participants.*Free.*3,200.*Premium/.test(copy));
    expect(capacity).toMatch(/keeps the participant limit[^.]*plan[^.]*opened/i);
    expect(capacity).toMatch(/upgrade from Free[^.]*211[^.]*until[^.]*reopen/i);
  });

  it("uses enforced question length and capacities and describes room permissions", () => {
    const page = text(markup(LiveQaPage));
    // Deliberately different fixture limits, to catch a number copied from the offer.
    expect(page).toContain("questions up to 271 characters");
    expect(page).toContain("211 participants on Free and 3,200 on Premium");
    expect(page).toMatch(/in a browser with no account.*upvote.*take a vote back/);
    expect(page).toMatch(/host or a moderator.*approve or reject.*pin.*mark it answered/);
    expect(page).toMatch(/administrator closes.*asking and voting stop.*Members.*Report.*administrators.*CSV/);
    expect(PERMISSIONS_BY_ROLE.admin).toContain("room:manage");
    expect(PERMISSIONS_BY_ROLE.moderator).toEqual(expect.arrayContaining(["room:read", "question:moderate"]));
    expect(PERMISSIONS_BY_ROLE.moderator).not.toContain("room:manage");
    expect(source("src/components/screens/HostRoom.tsx")).toContain("closed && report");
    expect(source("src/components/screens/ProjectorScreen.tsx")).toContain('rankQuestions(questions, "top", false, nowId)');
    expect(source("src/lib/question-order.ts")).toContain("return b.votes - a.votes");
    expect(source("src/components/screens/RoomPage.tsx")).toContain("QUESTION_CONTROLS.ask");
  });

  it("opens the guide with the facts and real anchors and ends with Next and Live Q&A", () => {
    const html = markup(OpenARoomPage);
    expect(text(html)).toMatch(/Who Organization administrator Plan Free or Premium Audience A browser with cookies enabled/);
    expect(headings(html).filter(([level]) => level === 1)).toEqual([[1, "Open a room"]]);
    const toc = html.match(/<nav class="guide-contents"[\s\S]+?<\/nav>/)![0];
    expect(links(toc)).toHaveLength(4);
    for (const destination of links(toc)) expect(html).toContain(`id="${destination.slice(1)}"`);
    const next = html.match(/<nav class="guide-next"[\s\S]+?<\/nav>/)![0];
    expect(links(next)).toEqual(["/docs/invite-participants", "/live-qa"]);
    expect(html.match(/<figcaption\b/g)).toHaveLength(3);
    expect(markup(LiveQaPage)).toContain(SAMPLE_ROOM.name.replace("&", "&amp;"));
  });

  it("gives both public pages canonical sitemap entries and leaves share images to their segments", () => {
    for (const [path, metadata] of [["/live-qa", liveQaMetadata], ["/brand", brandMetadata]] as const) {
      expect(sitemap().filter(entry => new URL(entry.url).pathname === path)).toHaveLength(1);
      expect(metadata.alternates?.canonical).toBe(path);
      expect(metadata.description).toBeTruthy();
      expect(metadata.openGraph).toBeUndefined();
      expect(metadata.twitter).toBeUndefined();
    }
  });
});
