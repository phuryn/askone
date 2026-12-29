import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import Link from "next/link";
import { parse } from "postcss";

const demoMock = vi.hoisted(() => ({ code: undefined as string | undefined }));

vi.mock("@/components/screens/PublicLayout", () => ({ PublicLayout: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/lib/demo-config", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/demo-config")>(),
  demoRoomCode: () => demoMock.code,
}));
vi.mock("server-only", () => ({}));

import SlidoAlternativePage, { metadata as slidoMetadata } from "@/app/slido-alternative/page";
import MentimeterAlternativePage, { metadata as mentimeterMetadata } from "@/app/mentimeter-alternative/page";
import AboutPage, { metadata as aboutMetadata } from "@/app/about/page";
import sitemap from "@/app/sitemap";
import { publicFooterGroups } from "@/components/kit/public-navigation";
import { PublicSignupButton } from "@/components/kit/PublicSignupButton";
import { COMPETITOR_FACTS_CHECKED, MENTIMETER_FACTS, SLIDO_FACTS } from "@/lib/competitor-facts";
import { SLIDES_FRESH_INSTALL_CAVEAT, SLIDES_FRESH_INSTALL_SHORT } from "@/lib/google-slides-copy";
import { COMPANY } from "@/lib/legal";
import { MAX_QUESTION, MAX_SURVEYS_PER_SESSION } from "@/lib/limits";
import { MAX_MODERATION_CONTEXT } from "@/lib/moderation-ai";
import { AI_MODERATION_CHECK, AI_MODERATION_MEASUREMENT } from "@/lib/moderation-measurement";
import { ORGANIZATION_CLOSED_RETENTION_DAYS } from "@/lib/organization-retention";
import { FREE, PREMIUM } from "@/lib/plan";
import { ISSUE_TRACKER_URL, STATUS_PAGE_URL } from "@/lib/status-page";
import { DEMO_FILM, filmDuration } from "@/lib/demo-film";
import { siteUrl } from "@/lib/site-url";
import { aboutStructuredData, homeStructuredData, LISTING_PROFILES, PUBLIC_REPOSITORY, REVIEW_PROFILES } from "@/lib/structured-data";
import { ZOOM_LIFETIME_SENTENCE } from "@/lib/zoom-policy";
import { headings, links, markup, normalise, source, text } from "./support/docs";

const APP = join(process.cwd(), "src", "app");
const pageExists = (path: string) => existsSync(join(APP, ...path.split("/").filter(Boolean), "page.tsx"));
const CURRENCY = /\p{Sc}\s*\d|\b(?:USD|EUR|GBP|PLN)\s*\d|\b\d[\d,.]*\s*(?:USD|EUR|GBP|PLN|dollars?|euros?|pounds?)\b/iu;
const pageText = (html: string) => normalise(html.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
const routeFile = (href: string) => {
  const path = href === "/r/ABC234" ? "/r/[code]" : href === "/sign-up" ? "/sign-up/[[...sign-up]]" : href;
  return pageExists(path);
};

function walkElements(node: ReactNode, visit: (element: ReactElement<Record<string, unknown>>) => void): void {
  if (Array.isArray(node)) {
    for (const child of node) walkElements(child, visit);
    return;
  }
  if (!isValidElement<Record<string, unknown>>(node)) return;
  visit(node);
  // These client components have hooks. The demo-link check only needs to
  // descend through the server composition to its plain anchor or Next Link.
  if (node.type === Link || node.type === PublicSignupButton) return;
  if (typeof node.type === "function") {
    const name = node.type.name;
    if (name === "ProductShot" || name === "SurveyShot" || name === "ComparisonTable") return;
    const rendered = (node.type as (props: Record<string, unknown>) => ReactNode)(node.props);
    walkElements(rendered, visit);
  } else if (node.props.children !== undefined) {
    walkElements(node.props.children as ReactNode, visit);
  }
}

describe("SEO comparison and About pages", () => {
  const pages = [
    ["/slido-alternative", SlidoAlternativePage, slidoMetadata, "A free Slido alternative for live Q&A and polls"],
    ["/mentimeter-alternative", MentimeterAlternativePage, mentimeterMetadata, "A free Mentimeter alternative for live Q&A, polls and word clouds"],
    ["/about", AboutPage, aboutMetadata, "About AskOne"],
  ] as const;

  it.each(pages)("%s sets canonical, concise metadata, one H1, sitemap and footer links", (path, Page, metadata, h1) => {
    demoMock.code = undefined;
    expect(metadata.alternates?.canonical).toBe(path);
    expect(typeof metadata.title).toBe("string");
    expect(`${metadata.title} — AskOne`.split("AskOne").length - 1).toBe(1);
    expect(metadata.description).toBeTruthy();
    expect(metadata.description!.length).toBeLessThanOrEqual(155);
    expect(metadata.openGraph).toBeUndefined();
    expect(metadata.twitter).toBeUndefined();

    const html = markup(Page);
    const allHeadings = headings(html);
    expect(allHeadings.filter(([level]) => level === 1)).toEqual([[1, h1]]);
    for (let i = 1; i < allHeadings.length; i += 1) {
      expect(allHeadings[i][0] - allHeadings[i - 1][0], `${path}: ${JSON.stringify(allHeadings[i])}`).toBeLessThanOrEqual(1);
    }

    expect(sitemap().filter(entry => new URL(entry.url).pathname === path)).toHaveLength(1);
    const footerHrefs = publicFooterGroups().flatMap(group => group.links.map(link => link.href));
    expect(footerHrefs).toContain(path);
  });

  it.each(pages)("%s resolves every internal link, opens external links safely and never hardcodes WQYJ7G", (path, Page) => {
    demoMock.code = "ABC234";
    const html = markup(Page);
    expect(html).not.toContain("WQYJ7G");
    expect(source(`src/app${path}/page.tsx`)).not.toContain("WQYJ7G");

    for (const href of links(html)) {
      if (href.startsWith("mailto:")) continue;
      if (href.startsWith("/")) {
        expect(href).not.toContain("#");
        expect(routeFile(href), `${path} links to ${href}`).toBe(true);
      }
    }
    const anchors = [...html.matchAll(/<a\b[^>]*>/g)].map(([tag]) => tag);
    for (const anchor of anchors) {
      const href = anchor.match(/href="([^"]+)"/)?.[1] ?? "";
      if (/^https?:\/\//.test(href)) {
        expect(anchor, `${path}: ${href}`).toContain('target="_blank"');
        expect(anchor, `${path}: ${href}`).toContain('rel="noopener noreferrer"');
      }
    }
  });

  it.each(pages)("%s uses a plain anchor full load for the demo room and omits it when unconfigured", (_path, Page) => {
    demoMock.code = undefined;
    expect(links(markup(Page)).filter(href => href.startsWith("/r/"))).toEqual([]);

    demoMock.code = "ABC234";
    const demoTypes: unknown[] = [];
    walkElements(createElement(Page), element => {
      if (element.props.href === "/r/ABC234" && (element.type === "a" || element.type === Link)) {
        demoTypes.push(element.type);
      }
    });
    expect(demoTypes.length).toBeGreaterThanOrEqual(2);
    expect(demoTypes.every(type => type === "a")).toBe(true);
  });

  it("carries the shared Google Slides caveat everywhere AskOne's Slides support is named", () => {
    demoMock.code = undefined;
    const caveat = normalise(SLIDES_FRESH_INSTALL_CAVEAT);
    const short = normalise(SLIDES_FRESH_INSTALL_SHORT);
    for (const Page of [SlidoAlternativePage, MentimeterAlternativePage, AboutPage]) {
      const html = markup(Page);
      expect(text(html).includes(caveat) || text(html).includes(short)).toBe(true);
      // Every AskOne table cell, list item or paragraph mentioning AskOne + Slides carries the caveat.
      const askOneBlocks = [
        ...[...html.matchAll(/<td class="compare-table__ours">([\s\S]*?)<\/td>/g)].map(([, body]) => body),
        ...[...html.matchAll(/<(?:p|li)>([\s\S]*?)<\/(?:p|li)>/g)].map(([, body]) => body),
      ].map(text);
      for (const block of askOneBlocks) {
        if (!/Google Slides/i.test(block)) continue;
        // Mentimeter's own paragraph ("With Mentimeter ... Google Slides embedding requires Pro") is about Mentimeter, not AskOne.
        if (/^With Mentimeter,/.test(block)) continue;
        expect(block.includes(caveat) || block.includes(short), block).toBe(true);
      }
    }
  });

  it("states truthful AskOne facts with no AskOne price literal, no false AI-deletion or moderator-count claims, and the L57 check", () => {
    demoMock.code = undefined;
    const slidoHtml = markup(SlidoAlternativePage);
    const mentiHtml = markup(MentimeterAlternativePage);
    const aboutHtml = markup(AboutPage);

    // Zero currency amounts anywhere on /about, and zero in AskOne's comparison column cells.
    expect(CURRENCY.test(text(aboutHtml))).toBe(false);
    for (const html of [slidoHtml, mentiHtml]) {
      const ourCells = [...html.matchAll(/<td class="compare-table__ours">([\s\S]*?)<\/td>/g)].map(([, body]) => text(body));
      expect(ourCells.length).toBeGreaterThanOrEqual(10);
      for (const cell of ourCells) expect(CURRENCY.test(cell), cell).toBe(false);
      expect(links(html)).toContain("/pricing");
    }

    // Competitor pages keep dated third-party attribution and trademark lines.
    expect(text(slidoHtml)).toContain(`checked on ${COMPETITOR_FACTS_CHECKED}`);
    expect(text(slidoHtml)).toContain(normalise(SLIDO_FACTS.trademarkNotice));
    expect(text(mentiHtml)).toContain(`checked on ${COMPETITOR_FACTS_CHECKED}`);
    expect(text(mentiHtml)).toContain(normalise(MENTIMETER_FACTS.trademarkNotice));

    const measurement = normalise(AI_MODERATION_MEASUREMENT);
    for (const html of [slidoHtml, mentiHtml, aboutHtml]) {
      const copy = text(html);
      expect(copy).toContain(measurement);
      expect(copy).toContain(AI_MODERATION_CHECK.date);
      expect(copy).toContain(`${AI_MODERATION_CHECK.medianMs} ms`);
      expect(copy).not.toMatch(/Nothing the AI holds back is deleted|9 December 2026|203 ms/i);
      expect(copy).toContain("The AI never deletes a question");
      expect(copy).not.toMatch(/never deletes anything/i);
      expect(copy).toContain(`up to ${MAX_MODERATION_CONTEXT} characters of its description`);
      expect(copy).toMatch(/no participant name, cookie or IP address/i);
      expect(copy).not.toMatch(/unlimited moderators|unlimited team members/i);
      expect(copy).toContain("administrator and moderator roles");
      expect(copy).toContain(`${MAX_SURVEYS_PER_SESSION}`);
      expect(copy).toContain(`${ORGANIZATION_CLOSED_RETENTION_DAYS} days`);
    }

    // Closed-room Report is counts/totals only; never claims every question is in the Report.
    for (const html of [slidoHtml, mentiHtml]) {
      const copy = text(html);
      expect(copy).not.toMatch(/Full Q&A and survey totals in the closed-room Report|question .* stays visible in the Report/i);
      expect(copy).toContain("closed-room Report");
    }

    // Plugins named as /chatgpt and /claude do.
    for (const html of [slidoHtml, mentiHtml, aboutHtml]) {
      const copy = text(html);
      expect(copy).toContain("AskOne for ChatGPT");
      expect(copy).toContain("AskOne plugin for Claude");
      expect(links(html)).toEqual(expect.arrayContaining(["/chatgpt", "/claude", "/mcp"]));
    }

    // Anonymous lifetime sentence on /slido-alternative and /about.
    expect(text(slidoHtml)).toContain(normalise(ZOOM_LIFETIME_SENTENCE));
    expect(text(aboutHtml)).toContain(normalise(ZOOM_LIFETIME_SENTENCE));

    // Honesty bullets kept.
    expect(text(slidoHtml)).toMatch(/does not have a PowerPoint add-in, a Microsoft Teams app or a Webex integration/);
    expect(text(slidoHtml)).toMatch(/does not offer SSO\/SAML/);
    expect(text(mentiHtml)).toMatch(/not a PowerPoint add-in or Microsoft Teams app/);
  });

  it("derives every AskOne capacity and limit from its exported constant (not hardcoded literals)", async () => {
    vi.resetModules();
    vi.doMock("@/components/screens/PublicLayout", () => ({ PublicLayout: ({ children }: { children: ReactNode }) => children }));
    vi.doMock("@/lib/demo-config", async importOriginal => ({
      ...await importOriginal<typeof import("@/lib/demo-config")>(),
      demoRoomCode: () => undefined,
    }));
    vi.doMock("server-only", () => ({}));
    vi.doMock("@/lib/plan", () => ({
      FREE: { ...FREE, activeRoomLimit: 2, participantCap: 173 },
      PREMIUM: { ...PREMIUM, activeRoomLimit: 14, participantCap: 2450 },
    }));
    vi.doMock("@/lib/limits", async importOriginal => ({
      ...await importOriginal<typeof import("@/lib/limits")>(),
      MAX_QUESTION: 412,
      MAX_SURVEYS_PER_SESSION: 77,
      MAX_MODERATION_CONTEXT: 345,
    }));
    vi.doMock("@/lib/organization-retention", () => ({ ORGANIZATION_CLOSED_RETENTION_DAYS: 45, ROOM_RETENTION: "A closed room is deleted automatically 45 days after it closes." }));
    vi.doMock("@/lib/ban", async importOriginal => ({
      ...await importOriginal<typeof import("@/lib/ban")>(),
      BAN_DURATION_HOURS: 36,
    }));

    const { default: Slido } = await import("@/app/slido-alternative/page");
    const { default: Menti } = await import("@/app/mentimeter-alternative/page");
    const { default: About } = await import("@/app/about/page");

    const slido = text(markup(Slido));
    const menti = text(markup(Menti));
    const about = text(markup(About));

    for (const copy of [slido, menti, about]) {
      expect(copy).toContain("173");
      expect(copy).toContain("2,450");
      expect(copy).toContain("2 active rooms");
      expect(copy).toContain("14 active rooms");
      expect(copy).toContain("77");
      expect(copy).toContain("45 days");
      expect(copy).toContain("345 characters");
    }
    expect(slido).toContain("412 characters");
    expect(slido).toContain("36 hours");
    expect(about).toContain("412 characters");

    vi.doUnmock("@/lib/plan");
    vi.doUnmock("@/lib/limits");
    vi.doUnmock("@/lib/organization-retention");
    vi.doUnmock("@/lib/ban");
    vi.resetModules();
  });

  it("serves /slido-alternative's demo film with captions, and VideoObject JSON-LD of only what the page shows", () => {
    const html = markup(SlidoAlternativePage);
    const site = siteUrl();
    // The player: nothing downloads before play, captions, the poster, no third-party frame.
    const player = html.match(/<video\b[^>]*>[\s\S]*?<\/video>/)?.[0] ?? "";
    expect(player).toContain('preload="none"');
    expect(player).toContain(`poster="${DEMO_FILM.poster}"`);
    expect(player).toContain(`<source src="${DEMO_FILM.video}" type="video/mp4"/>`);
    expect(player).toMatch(new RegExp(`<track kind="captions" src="${DEMO_FILM.captions}" srcLang="en"`, "i"));
    expect(html).not.toMatch(/<iframe\b|youtube\.com\/embed|youtube-nocookie/i);
    expect(headings(html)).toContainEqual([2, `Watch AskOne in ${DEMO_FILM.seconds} seconds`]);
    // Tags dropped without a space, so "title. description" reads as the caption does.
    expect(normalise(html.replace(/<[^>]*>/g, ""))).toContain(normalise(`${DEMO_FILM.title}. ${DEMO_FILM.description} Narrated, with English captions. Also on YouTube.`));
    expect(links(html)).toContain(DEMO_FILM.youtube);

    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
    expect(blocks).toHaveLength(1);
    expect(html).not.toContain("FAQPage");
    const organization = homeStructuredData(site)["@graph"].find(node => node["@type"] === "Organization")!;
    expect(blocks[0]).toEqual({
      "@context": "https://schema.org",
      "@type": "VideoObject",
      "@id": new URL("/slido-alternative#demo-film", site).href,
      name: DEMO_FILM.title,
      description: DEMO_FILM.description,
      thumbnailUrl: [new URL(DEMO_FILM.poster, site).href],
      uploadDate: DEMO_FILM.uploadDate,
      sameAs: DEMO_FILM.youtube,
      duration: "PT1M11S",
      contentUrl: new URL(DEMO_FILM.video, site).href,
      inLanguage: "en",
      publisher: { "@type": "Organization", "@id": organization["@id"], name: organization.name, url: organization.url },
    });
    expect(filmDuration(DEMO_FILM.seconds)).toBe("PT1M11S");
    expect(filmDuration(45)).toBe("PT45S");
  });

  it("renders /about's entity, bio, disclosure, contact fallback and AboutPage JSON-LD (and none on /mentimeter-alternative)", () => {
    demoMock.code = undefined;
    // /mentimeter-alternative emits no JSON-LD; neither comparison page has FAQPage schema.
    const mentimeterHtml = markup(MentimeterAlternativePage);
    expect(mentimeterHtml).not.toContain("application/ld+json");
    expect(mentimeterHtml).not.toContain("FAQPage");

    vi.stubEnv("NEXT_PUBLIC_LEGAL_CONTACT_EMAIL", "help@example.test");
    const withEmail = markup(AboutPage);
    vi.stubEnv("NEXT_PUBLIC_LEGAL_CONTACT_EMAIL", "");
    const withoutEmail = markup(AboutPage);
    vi.unstubAllEnvs();

    // Bio line, spelling, link, no headshot, disclosure.
    const copy = pageText(withEmail);
    expect(copy).toContain(COMPANY.name);
    expect(copy).toContain(COMPANY.street);
    expect(copy).toContain("Pawel Huryn writes The Product Compass, a newsletter on AI product management with 142,000 subscribers.");
    expect(copy).not.toContain("Paweł");
    expect(withEmail).toContain('href="https://www.productcompass.pm"');
    expect(withEmail).not.toMatch(/<img\b/i);
    expect(copy).toContain(`When pages on The Product Compass compare live Q&A tools and include AskOne, both properties belong to ${COMPANY.name} We state that relationship openly on both sites.`);
    expect(copy).not.toContain("z o.o..");

    // Contact email vs postal fallback, status page, GitHub.
    expect(withEmail).toContain('href="mailto:help@example.test"');
    expect(withoutEmail).not.toContain("mailto:");
    expect(withoutEmail).not.toContain("contact@askone.org");
    for (const href of [STATUS_PAGE_URL, ISSUE_TRACKER_URL, PUBLIC_REPOSITORY, "/docs", "/support", "/privacy", "/terms"]) {
      expect(links(withEmail)).toContain(href);
    }
    // Every sameAs profile is a link a visitor can follow from /about (structured-data.ts: no field the site does not show).
    const organization = homeStructuredData(new URL("https://askone.test"))["@graph"].find(n => n["@type"] === "Organization")!;
    for (const href of (organization as { sameAs: string[] }).sameAs) expect(links(withEmail)).toContain(href);
    const flat = normalise(withEmail.replace(/<[^>]*>/g, ""));
    expect(flat).toContain(`Write a review of AskOne on ${REVIEW_PROFILES[0].name}, ${REVIEW_PROFILES[1].name} or ${REVIEW_PROFILES[2].name}. AskOne is also listed on ${LISTING_PROFILES[0].name} and ${LISTING_PROFILES[1].name}.`);

    // Structured data on /about only: AboutPage targeting the homepage's Organization @id.
    const ldBlocks = [...withEmail.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    expect(ldBlocks).toHaveLength(1);
    expect(withEmail).not.toContain("FAQPage");
    const parsed = JSON.parse(ldBlocks[0][1]);
    const homeOrg = homeStructuredData(new URL("https://askone.test"))["@graph"].find(n => n["@type"] === "Organization")!;
    const aboutData = aboutStructuredData(new URL("https://askone.test"), "help@example.test");
    const aboutOrg = aboutData["@graph"].find(n => n["@type"] === "Organization")!;
    const aboutPageNode = aboutData["@graph"].find(n => n["@type"] === "AboutPage")!;
    expect(aboutOrg["@id"]).toBe(homeOrg["@id"]);
    expect(aboutPageNode.mainEntity).toEqual({ "@id": homeOrg["@id"] });
    expect(parsed["@graph"].some((n: { "@type": string }) => n["@type"] === "AboutPage")).toBe(true);
    expect(parsed["@graph"].find((n: { "@type": string }) => n["@type"] === "Organization")?.email).toBe("help@example.test");

    const ldWithoutEmail = JSON.parse(withoutEmail.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
    expect(ldWithoutEmail["@graph"].find((n: { "@type": string }) => n["@type"] === "Organization")?.email).toBeUndefined();
  });

  it("defines the comparison table primitive in design/kit.css with responsive phone stacking", () => {
    const css = parse(readFileSync("design/kit.css", "utf8"));
    let hasTable = false;
    let hasPhoneStack = false;
    css.walkRules(rule => {
      if (rule.selector === ".compare-table") hasTable = true;
      if (rule.selector === ".compare-table__col-label" && rule.parent?.type === "atrule") hasPhoneStack = true;
    });
    expect(hasTable).toBe(true);
    expect(hasPhoneStack).toBe(true);
    expect(renderToStaticMarkup(createElement(SlidoAlternativePage))).toContain('class="compare-table"');
    expect(renderToStaticMarkup(createElement(MentimeterAlternativePage))).toContain('class="compare-table"');
  });
});
