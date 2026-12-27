import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// The owner's point for the public pages (2026-12-27): AI moderation lets one
// host run a session without a moderator. Each page that sells moderation says
// so, and says what the AI does with what it is unsure about, so the claim
// never reads as "nothing ever waits for a person".
vi.mock("@/components/screens/PublicLayout", () => ({ PublicLayout: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/lib/demo-config", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/demo-config")>(),
  demoRoomCode: () => undefined,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/lib/session", () => ({ currentCaller: vi.fn() }));
vi.mock("@clerk/nextjs", () => ({ PricingTable: () => null }));

import SlidoAlternativePage from "@/app/slido-alternative/page";
import MentimeterAlternativePage from "@/app/mentimeter-alternative/page";
import { Landing } from "@/components/screens/Landing";
import { MODERATION_CHOICES } from "@/lib/moderation-copy";
import { ACTIVE_ROOM_DEFINITION } from "@/lib/room-schedule";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&rsquo;|’/g, "'")
  .replace(/&amp;/g, "&").replace(/\s+/g, " ");

// Round 79: questions also wait when the provider is down, the daily allowance
// is spent or the blocklist matches, so no page may say only unsure ones wait;
// and screening cannot stop an ordinary question posted twice, so no page may
// say spam is kept off the wall.
const OVERCLAIMS = [/only what it isn't sure about/i, /keeps abuse and spam off/i, /abuse and spam stay off/i];

describe("AI moderation lets one host run the session", () => {
  it("the landing says it in the hero and in the moderation card", () => {
    const page = text(renderToStaticMarkup(createElement(Landing, { initialSignedIn: false })));
    expect(page).toContain("Free AI moderation screens questions for abuse and spam, so you can run the session alone, without a moderator.");
    expect(page).toContain("No moderator needed");
    expect(page).toMatch(/publishes the clear ones and holds back the rest, so one host can run the room/);
    expect(page).toContain("How our free AI moderation did in testing");
    for (const claim of OVERCLAIMS) expect(page).not.toMatch(claim);
  });

  // Newcomer readers (2026-12-27): a team host couldn't tell that a person can
  // hold every question, and "active room" was never defined on the landing.
  it("the landing says what Human moderation does, in the chooser's own words, and what an active room is", () => {
    const page = text(renderToStaticMarkup(createElement(Landing, { initialSignedIn: false })));
    const human = MODERATION_CHOICES.find(choice => choice.mode === "manual")!.hint;
    expect(page).toContain(`Prefer a person? With Human moderation, ${human.charAt(0).toLowerCase()}${human.slice(1)} Or choose no moderation.`);
    expect(page).toContain(ACTIVE_ROOM_DEFINITION.replace(/’/g, "'"));
  });

  it.each([
    ["/mentimeter-alternative", MentimeterAlternativePage, "One host can run the session alone."],
    ["/slido-alternative", SlidoAlternativePage, "A speaker can run Q&A alone."],
  ] as const)("%s says it in the table and in the moderation section", (_path, Page, alone) => {
    const page = text(renderToStaticMarkup(createElement(Page)));
    expect(page).toContain("AI moderation works without a human moderator");
    expect(page).toContain("publishes the clear ones at once and holds back the rest.");
    expect(page).toContain(alone);
    for (const claim of OVERCLAIMS) expect(page).not.toMatch(claim);
  });
});
