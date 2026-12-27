import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Real public screens, plan questions and kit. Clerk rendering and session are
// mocked. Deliberately different plan allowances prove that marketing derives
// its limits. Live Clerk readiness, checkout and layout belong to browser tests.
const mocks = vi.hoisted(() => ({
  caller: vi.fn(),
  headers: vi.fn(),
  pricing: vi.fn(),
  free: { planName: "Free", activeRoomLimit: 3, participantCap: 275 },
  premium: { planName: "Premium", activeRoomLimit: 12, participantCap: 2500 },
}));
// Rendering a whole public page renders its header, whose theme switch reads the router.
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/session", () => ({ currentCaller: mocks.caller }));
vi.mock("@/app/branding-actions", () => ({ dismissBrandingBanner: vi.fn() }));
vi.mock("@/lib/plan", () => ({ FREE: mocks.free, PREMIUM: mocks.premium }));
vi.mock("@clerk/nextjs", () => ({ PricingTable: mocks.pricing }));
import PricingPage, { metadata } from "@/app/pricing/page";
import { AI_MODERATION_MEASUREMENT, Landing } from "@/components/screens/Landing";
import { BrandBanner } from "@/components/screens/BrandBanner";
import { PREMIUM_BRANDING_OFFER } from "@/lib/branding";
import { AI_MODERATION_CHECK } from "@/lib/moderation-measurement";
import { SLIDES_FRESH_INSTALL_CAVEAT } from "@/lib/google-slides-copy";
import { SAMPLE_ROOM } from "@/lib/shot-samples";
import { ACTIVE_ROOM_DEFINITION } from "@/lib/room-schedule";

const text = (html: string) => html.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&");
function pricingSection(html: string) {
  const section = html.match(/<section\b[^>]*id="pricing"[^>]*>([\s\S]*?)<\/section>/);
  expect(section, "the pricing section must be in the server HTML").not.toBeNull();
  return section![1];
}
function expectTableAfterHeading(html: string) {
  expect(html.match(/data-clerk-payer="organization"/g)).toHaveLength(1);
  expect(pricingSection(html)).toMatch(/^<h([12])\b[^>]*>[^<]+<\/h\1>\s*<div data-clerk-payer="organization"/);
}
// Match each promise to the question it answers, independent of card order.
function pricingAnswers(html: string) {
  const section = html.match(/<section\b[^>]*id="pricing-questions"[^>]*>([\s\S]*?)<\/section>/);
  expect(section, "pricing questions must be in the server HTML").not.toBeNull();
  const cards = [...section![1].matchAll(/<h3\b[^>]*>(.*?)<\/h3>\s*<p\b[^>]*>(.*?)<\/p>/gs)];
  expect(cards).toHaveLength(6);
  return (topic: RegExp) => {
    const card = cards.find(([, title]) => topic.test(text(title)));
    expect(card, `missing pricing answer for ${topic}`).toBeDefined();
    return text(card![2]);
  };
}
function expectLimits(answer: ReturnType<typeof pricingAnswers>) {
  const { free, premium } = mocks;
  const active = answer(/rooms.*at once/i);
  const rooms = free.activeRoomLimit === 1 ? "room" : "rooms";
  expect(active).toContain(ACTIVE_ROOM_DEFINITION);
  expect(active).toContain(`${free.activeRoomLimit} active ${rooms} at a time on ${free.planName}`);
  expect(active).toContain(`up to ${premium.activeRoomLimit} on ${premium.planName}`);
  const participants = answer(/participant limit/i);
  expect(participants).toMatch(/each room[^.]*own participant limit/i);
  for (const plan of [free, premium]) {
    expect(participants).toContain(`${plan.participantCap.toLocaleString("en-US")} on ${plan.planName}`);
  }
}
function expectBrandingScopes(offer: string) {
  const claim = offer.split(".").find(sentence => sentence.includes("organization pages"));
  expect(claim).toBeDefined();
  const [memberScope, audienceScope] = claim!.split("organization pages");
  expect(memberScope).toMatch(/colours/);
  expect(memberScope).not.toMatch(/logo/);
  expect(audienceScope).toMatch(/logo.*colours.*audience phones.*wall/);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.caller.mockResolvedValue(null);
  mocks.headers.mockResolvedValue(new Headers());
  mocks.pricing.mockImplementation(({ for: payer }: { for: string }) =>
    createElement("div", { "data-clerk-payer": payer }));
  Object.assign(mocks.free, { activeRoomLimit: 3, participantCap: 275 });
  Object.assign(mocks.premium, { activeRoomLimit: 12, participantCap: 2500 });
});

describe("public pricing offer", () => {
  it.each([
    ["signed out", null],
    ["administrator", { userId: "admin", orgId: "org-a", orgRole: "org:admin" }],
    ["moderator", { userId: "moderator", orgId: "org-a", orgRole: "org:moderator" }],
  ])("always mounts organization pricing for %s on /pricing", async (_role, caller) => {
    mocks.caller.mockResolvedValue(caller);
    const html = renderToStaticMarkup(await PricingPage());
    expectTableAfterHeading(html);
    expect(html.indexOf("pricing-questions")).toBeGreaterThan(html.indexOf("data-clerk-payer"));
    expect(html).not.toContain('class="plans"');
    // The public links depend on the cookie hint. A mocked caller alone
    // leaves the signed-out links in the first HTML.
    expect(pricingSection(html)).toMatch(/<a\b[^>]*href="\/sign-up"[^>]*>Start free<\/a>/);
    expect(html).not.toContain('href="/rooms"');
    expect(mocks.caller).not.toHaveBeenCalled();
  });

  it("explains Free features, paid capacity and branding, and billing without Clerk's cards", async () => {
    mocks.pricing.mockReturnValue(null);
    const html = renderToStaticMarkup(await PricingPage());
    const answer = pricingAnswers(html);
    const free = answer(/Free/i);
    for (const capability of ["Q&A", "surveys", "projector", "moderators"]) {
      expect(free, `${capability} must be included in Free`).toContain(capability);
    }
    expect(free).toMatch(/optional moderation|moderation is optional/i);
    expect(free).toMatch(/every plan[^.]*AI moderation[^.]*fair use/i);
    expect(free).toMatch(/audience[^.]*an AskOne invitation/i);
    expect(free).not.toMatch(/logo|colours|your branding|paid only|pay for (?:AI|moderation|moderators)/i);
    const premium = answer(/Premium/i);
    expect(premium).toMatch(/same features/i);
    expect(premium).toMatch(/more capacity/i);
    expect(premium).toContain(PREMIUM_BRANDING_OFFER);
    expectBrandingScopes(premium);
    expect(premium).toMatch(/rooms (?:you open|opened) on Premium[^.]*no AskOne invitations/i);
    const billing = answer(/per presenter/i);
    expect(billing).toMatch(/^No\b/i);
    expect(billing).toMatch(/one plan[^.]*whole organization/i);
    expect(text(html)).not.toMatch(/\p{Sc}|rooms_\d+|participants_\d+|ai_questions_\d+/u);
    expect(text(html)).not.toMatch(/no credit card|trial clock/i);
  });

  it("explains concurrent rooms, separate participant limits and upgrades without Clerk's cards", async () => {
    mocks.pricing.mockReturnValue(null);
    const answer = pricingAnswers(renderToStaticMarkup(await PricingPage()));
    expectLimits(answer);
    const participants = answer(/participant limit/i);
    expect(participants).toMatch(/no monthly (?:participant )?pool/i);
    expect(participants).toMatch(/(?:no|or) monthly reset/i);
    const upgrade = answer(/upgrade/i);
    expect(upgrade).toMatch(/keeps the participant limit[^.]*plan[^.]*opened/i);
    expect(upgrade).toMatch(/upgrade from Free[^.]*stays at 275[^.]*until[^.]*reopen/i);
    expect(upgrade).toMatch(/or[^.]*next scheduled session/i);
  });

  it("renders the member links from the cookie without reading the session", async () => {
    mocks.headers.mockResolvedValue(new Headers({ cookie: "__client_uat=0; __client_uat_test=123" }));
    const html = renderToStaticMarkup(await PricingPage());
    expect(html.match(/>Your rooms<\/a>/g)).toHaveLength(2);
    expect(html).toMatch(/<a\b[^>]*href="\/rooms"[^>]*>Go to your rooms<\/a>/);
    expect(html).not.toContain('href="/sign-up"');
    expect(mocks.caller).not.toHaveBeenCalled();
  });

  it("puts the landing table directly after the heading and keeps the billing note on both pages", async () => {
    const landing = renderToStaticMarkup(createElement(Landing, { initialSignedIn: false }));
    const pricing = renderToStaticMarkup(await PricingPage());
    expectTableAfterHeading(landing);
    expect(landing).not.toContain("pricing-questions");
    const billing = (html: string) => [...pricingSection(html).matchAll(/<p class="lander__fine">([\s\S]*?)<\/p>/g)]
      .map(match => text(match[1]));
    expect(billing(landing), "the landing page says who handles billing").toHaveLength(1);
    expect(billing(pricing)[0]).toMatch(/plans.*organization.*prices.*payment.*cancellation.*Clerk/i);
    expect(billing(landing)[0].endsWith(billing(pricing)[0]), "and both pages say the same thing about billing").toBe(true);
    // With Clerk's script blocked, the landing still states each plan's limits.
    expect(billing(landing)[0]).toContain("Free: 3 active rooms and 275 participants per room.");
    expect(billing(landing)[0]).toContain("Premium: up to 12 active rooms and 2,500 participants per room.");
    expectBrandingScopes(text(landing));
    expect(text(landing)).not.toMatch(/no credit card|trial clock|included in Free|Free includes/i);
  });

  it("leaves only the heading and fine print in landing pricing without Clerk's cards", () => {
    mocks.pricing.mockReturnValue(null);
    const landing = renderToStaticMarkup(createElement(Landing, { initialSignedIn: false }));
    expect(landing).not.toContain("data-clerk-payer");
    const section = pricingSection(landing);
    // React separates adjacent text with `<!-- -->`; nothing else may sit between the heading and the fine print.
    expect(section.replace(/<!-- -->/g, "")).toMatch(/^<h2\b[^>]*>Plans for the room you run\.<\/h2>\s*<p class="lander__fine">[^<]+<\/p>$/);
    expect(text(section)).not.toMatch(/\p{Sc}|rooms_\d+|participants_\d+|ai_questions_\d+/u);
    expect(text(section)).toContain("Free: 3 active rooms and 275 participants per room.");
    expect(landing).toContain('href="/pricing"');
  });

  it("reads changed allowances and handles a singular room without hardcoded plan numbers", async () => {
    Object.assign(mocks.free, { activeRoomLimit: 1, participantCap: 3210 });
    Object.assign(mocks.premium, { activeRoomLimit: 17, participantCap: 12345 });
    const html = renderToStaticMarkup(await PricingPage());
    const answer = pricingAnswers(html);
    expectLimits(answer);
    expect(answer(/upgrade/i)).toMatch(/upgrade from Free[^.]*3,210[^.]*reopen/i);
    expect(text(html)).not.toMatch(/\b275\b|\b2,500\b/);
    const landing = renderToStaticMarkup(createElement(Landing, { initialSignedIn: false }));
    const hero = landing.match(/<section class="lander__hero">([\s\S]*?)<\/section>/)?.[1] ?? "";
    expect(text(hero)).toContain("Free gives you 1 active room and up to 3,210 participants per room.");
    expect(text(hero)).not.toMatch(/\b275\b|\b100\b/);
  });

  it("derives the pricing metadata from the same allowances", () => {
    expect(metadata.description).toContain("Free: 3 active rooms, 275 participants per room");
    expect(metadata.description).toContain("Q&A and surveys");
    expect(metadata.description).toContain("Premium: up to 12 active rooms and 2,500 participants per room");
    // Branding is named, never scoped here: the page's own offer carries the
    // scope, and an unscoped "logo" would promise it on member pages too.
    expect(metadata.description).toContain("custom branding");
    expect(metadata.description).not.toMatch(/logo/i);
  });

  it("keeps the pricing snippet whole where results pages cut it", () => {
    // About 155 characters. The real allowances give 146 (the mocked ones,
    // 147). The page's share card draws the same text.
    expect(metadata.description!.length).toBeLessThanOrEqual(155);
  });

  it("offers the same branding scopes in the free workspace's upgrade banner", () => {
    const markup = renderToStaticMarkup(createElement(BrandBanner, { organization: "org-a" }));
    expectBrandingScopes(text(markup));
    const orgInput = markup.match(/<input\b[^>]*\bname="organization"[^>]*>/)?.[0];
    expect(orgInput).toContain('type="hidden"');
    expect(orgInput).toContain('value="org-a"');
  });
});

describe("landing claims", () => {
  it("names the new-room AI default and both alternatives on every plan", () => {
    const html = renderToStaticMarkup(createElement(Landing, { initialSignedIn: false }));
    const offer = html.match(/<section[^>]*id="capabilities"[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? "";
    const moderation = text(offer.match(/No moderator needed<\/h3>([\s\S]*?)<\/article>/)?.[1] ?? "");
    expect(moderation).toMatch(/new rooms (?:default to|start with) AI moderation/i);
    expect(moderation).toMatch(/a person/i);
    expect(moderation).toMatch(/nobody|no moderation/i);
    expect(text(offer)).toMatch(/every plan/i);
    expect(moderation).toMatch(/AI moderation.*within fair use/i);
    expect(text(html)).not.toMatch(/pay for (?:AI|moderation|moderators)/i);
  });

  // The owner, 2026-12-27: the landing keeps the results and links to the AI
  // moderation page, which carries the whole disclosure (product-pages.test.ts
  // pins it there); a shortened copy here could only drift from it.
  it("leaves what the AI sees to the AI moderation page, linked from the results", () => {
    const html = renderToStaticMarkup(createElement(Landing, { initialSignedIn: false }));
    const band = html.match(/<section[^>]*id="moderation-check"[\s\S]*?<\/section>/)?.[0] ?? "";
    expect(band).toContain('href="/ai-moderation"');
    expect(text(band)).toContain("See how AI moderation works");
    expect(text(html)).not.toMatch(/What the AI sees|go to the model|cookie or IP/);
  });

  it("describes AI as a civility screen rather than a relevance judge", () => {
    const html = renderToStaticMarkup(createElement(Landing, { initialSignedIn: false }));
    const comparisonItems = [...html.matchAll(/<div class="compare__item">[\s\S]*?<span>([\s\S]*?)<\/span><\/div>/g)]
      .map(match => text(match[1]));
    // Scope this assertion to the AI claim. The page's survey specimens may
    // legitimately talk about topics, and matching the whole body would make
    // their copy capable of breaking an unrelated moderation contract.
    const ai = comparisonItems.find(item => /AI first pass/.test(item));
    expect(ai, "the comparison must explain the AI mode").toBeDefined();
    expect(ai).toMatch(/abuse and spam/);
    expect(ai).toMatch(/holds anything it is unsure about/);
    expect(ai).not.toMatch(/relevan|topical|(?:on|off)[ -]topic/i);
  });

  it("shows the two audience views and illustrates each step with inert product components", () => {
    const html = renderToStaticMarkup(createElement(Landing, { initialSignedIn: false }));
    const pictures = [...html.matchAll(/<figure class="shot shot--(\w+)">([\s\S]*?)<\/figure>/g)];
    expect(pictures.map(([, frame]) => frame)).toEqual(["wall", "phone", "wall", "phone", "window"]);
    for (const [, , shot] of pictures) {
      expect(shot).toMatch(/class="shot__stage"[^>]+inert=""[^>]+aria-hidden="true"/);
      expect(shot).toContain(SAMPLE_ROOM.questions[0].text);
      expect(shot).toMatch(/<figcaption[^>]*>Example /);
    }
    expect(pictures[2][2]).toContain(SAMPLE_ROOM.code);
    expect(pictures[4][2]).toContain(SAMPLE_ROOM.waiting);
    expect(html).not.toMatch(/<h[123][^>]*>\s*<a\b/);
    expect(mocks.caller).not.toHaveBeenCalled();
  });

  it("reads the two outcomes, denominators and median from the check even if they change", () => {
    const original = { ...AI_MODERATION_CHECK };
    try {
      Object.assign(AI_MODERATION_CHECK, { civilRejected: 2, civil: 61, abuseThrough: 3, abuse: 28, medianMs: 205 });
      const html = renderToStaticMarkup(createElement(Landing, { initialSignedIn: false }));
      const values = [...html.matchAll(/<dd class="figures__value">([^<]+)<\/dd>/g)].map(match => match[1]);
      expect(values).toEqual(["2 of 61", "3 of 28", "205 ms"]);
    } finally {
      Object.assign(AI_MODERATION_CHECK, original);
    }
  });

  it("renders the dated classifier measurement from its one exported source", () => {
    const html = renderToStaticMarkup(createElement(Landing, { initialSignedIn: false }));
    const copy = text(html);
    expect(AI_MODERATION_MEASUREMENT.trim().length).toBeGreaterThan(0);
    expect(copy.split(AI_MODERATION_MEASUREMENT)).toHaveLength(2);

    // A rendered-value assertion alone would stay green if the sentence were
    // copied into JSX and the export later drifted. Pin the call site to the
    // constant without repeating its full prose in the test.
    const source = readFileSync(new URL("../../src/components/screens/Landing.tsx", import.meta.url), "utf8");
    expect(source).toContain("<LanderFine>{AI_MODERATION_MEASUREMENT}</LanderFine>");
  });

  it("describes the current moderation, survey and closed-room capabilities without the old promises", () => {
    const html = renderToStaticMarkup(createElement(Landing, { initialSignedIn: false }));
    const copy = text(html);
    expect(copy).toMatch(/moderator handles questions and surveys.*can’t open or close rooms/);
    expect(copy).toContain(SLIDES_FRESH_INSTALL_CAVEAT);
    expect(copy).toMatch(/Choose whether to hold new questions for approval.*change it mid-session/);
    expect(copy).toMatch(/ranked by the room/);
    expect(copy).toMatch(/no account and no unmuting/);
    const comparisonItems = [...html.matchAll(/<div class="compare__item">[\s\S]*?<span>([\s\S]*?)<\/span><\/div>/g)]
      .map(match => text(match[1]));
    const surveyBenefit = comparisonItems.find(item => /surveys/i.test(item));
    expect(surveyBenefit).toMatch(/surveys alongside Q&A.*reveal.*results when you choose/);
    expect(surveyBenefit!.match(/[.!?](?:\s|$)/g)).toHaveLength(1);
    expect(copy).toMatch(/After closing, the host can review.*export them as CSV/);
    expect(copy).toContain("Polls, quizzes and word clouds");
    expect(copy).not.toMatch(/primary key|one vote per person|everything stays|nothing expires|open[- ]text/i);
  });
});

describe("price ownership", () => {
  const currencyAmount = /\p{Sc}\s*\d|\b(?:USD|EUR|GBP|PLN)\s*\d|\b\d[\d,.]*\s*(?:USD|EUR|GBP|PLN|dollars?|euros?|pounds?)\b/iu;

  it.each(["$5/mo", "€ 10", "£9", "₹500", "₩1000", "₿0.002", "USD 15", "20 PLN", "30 euros"])(
    "recognizes a hardcoded price in %s", amount => { expect(currencyAmount.test(amount)).toBe(true); },
  );

  it("keeps hardcoded currency amounts out of application source, except dated competitor facts", () => {
    const source = join(process.cwd(), "src");
    // AskOne defers every AskOne price to Clerk's PricingTable on /pricing.
    // Third-party competitor figures live solely in this dated module.
    const competitorFacts = join(source, "lib", "competitor-facts.ts");
    const files = (directory: string): string[] => readdirSync(directory, { withFileTypes: true })
      .flatMap(entry => entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)])
      .filter(file => /\.(?:[cm]?[jt]sx?|css|json|svg|html?|mdx?|txt|xml|ya?ml)$/i.test(file) && file !== competitorFacts);
    const violations = files(source).flatMap(file => readFileSync(file, "utf8").split(/\r?\n/)
      .flatMap((line, index) => currencyAmount.test(line) ? [`${relative(source, file)}:${index + 1}: ${line.trim()}`] : []));
    expect(violations).toEqual([]);

    const thirdParty = readFileSync(competitorFacts, "utf8");
    expect(thirdParty).toContain('COMPETITOR_FACTS_CHECKED = "2 December 2026"');
    const askOnePrices = thirdParty.split(/\r?\n/)
      .filter(line => /AskOne|Premium/i.test(line) && currencyAmount.test(line));
    expect(askOnePrices).toEqual([]);
  });
});
