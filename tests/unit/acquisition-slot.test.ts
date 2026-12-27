import { readFileSync } from "node:fs";
import { parse } from "postcss";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/actions", () => ({
  saveQuestionAnswer: vi.fn(),
  markAnswered: vi.fn(), markUnanswered: vi.fn(), setPinned: vi.fn(),
  approveQuestion: vi.fn(), banParticipant: vi.fn(), rejectQuestion: vi.fn(), unapproveQuestion: vi.fn(),
}));
vi.mock("@/lib/participant-call", () => ({
  answerSurvey: vi.fn(), answerWordCloud: vi.fn(), askQuestion: vi.fn(), prepareParticipation: vi.fn(), setDisplayName: vi.fn(), setVote: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));

import { PlanQuestions } from "@/components/screens/PlanQuestions";
import { ROOM_OFFER, ROOM_OFFER_APPS, RoomBrand } from "@/components/kit/RoomBrand";
import { RoomPage } from "@/components/screens/RoomPage";
import type { PublicRoom } from "@/lib/rooms";
import type { PublicSurvey } from "@/lib/surveys";
import type { RoomOfferVariant } from "@/lib/room-offer";

// The acquisition slot ships on the one surface with no account behind it, so
// its only coverage that runs the real markup lives here: the visual set is
// outside the gate by owner decision (`AGENTS.md § 1.6`), and a link that
// silently stopped opening in a new tab, or a demo disclosure that appeared in
// every room, would reach production with every suite green.

const room: PublicRoom = { code: "ABC123", name: "Workshop", status: "open", here: 2, cap: 100,
  questionCount: 0, moderated: false, openFor: "4 min", closedOn: null, startsAt: null, startsTz: null, branded: false, brand: null };

const page = (over: Partial<{ demo: boolean; embed: boolean; banned: boolean; room: PublicRoom; surveys: PublicSurvey[];
  offer: RoomOfferVariant }> = {}) =>
  renderToStaticMarkup(createElement(RoomPage, {
    code: room.code, room: over.room ?? room, questions: [], view: "audience", answeredCount: 0,
    surveys: over.surveys ?? [], visitorName: null, hasVisitorCookie: false, banned: over.banned ?? false, banExpiresAt: null, waitingOnModeration: 0,
    options: { sort: "top", cursor: null }, nextCursor: null,
    demo: over.demo ?? false, embed: over.embed ?? false,
    offer: over.offer,
  }));

describe("the open demo room's footer", () => {
  const render = (props: Parameters<typeof RoomBrand>[0]) => renderToStaticMarkup(createElement(RoomBrand, props));

  it("carries the three-line disclosure through the composed room screen", () => {
    // Component-only pins would stay green if RoomPage stopped forwarding
    // `demo && open && !embed` through Screen. Read the composed slot and its
    // order: it follows the visible room name and precedes the legal footer.
    const demoPage = page({ demo: true });
    const roomName = demoPage.indexOf('class="roomhead__name"');
    const slot = demoPage.indexOf('class="room-brand room-brand--cta"');
    const footer = demoPage.indexOf("<footer");
    expect(roomName).toBeGreaterThanOrEqual(0);
    expect(slot).toBeGreaterThan(roomName);
    expect(footer).toBeGreaterThan(slot);

    const hook = demoPage.indexOf("Like what you see?");
    const reset = demoPage.indexOf("This demo resets every few hours.");
    const offer = demoPage.indexOf(ROOM_OFFER);
    expect(demoPage).toContain('<strong class="room-brand__hook">Like what you see?</strong>');
    expect(reset).toBeGreaterThan(hook);
    expect(offer).toBeGreaterThan(reset);
    expect(render({ demo: true, demoDisclosure: true })).toContain(
      `<span class="room-brand__line"><span class="room-brand__verb">${ROOM_OFFER}</span> · <span class="room-brand__go">askone.org <span aria-hidden="true">↗</span></span></span>`,
    );
    expect(demoPage.split(ROOM_OFFER).length - 1).toBe(1);
    expect(demoPage).toContain("utm_source=demo");
    expect(demoPage).not.toContain("utm_source=room");
    expect(demoPage).not.toContain(ROOM_OFFER_APPS);
  });

  it("leaves every other state with the ordinary offer and no demo disclosure", () => {
    const closed = page({ demo: true, room: { ...room, status: "closed", closedOn: "2026-09-21" } });
    const ordinaryPages = [
      closed,
      page({ demo: true, room: { ...room, status: "prepared" } }),
      page({ demo: true, banned: true }),
    ];
    for (const ordinary of ordinaryPages) {
      expect(ordinary).toContain(ROOM_OFFER);
      expect(ordinary).toContain("room-brand__offer");
      expect(ordinary).toContain("utm_source=room");
      expect(ordinary).not.toContain("Like what you see?");
      expect(ordinary).not.toContain("This demo resets every few hours.");
      expect(ordinary).not.toContain("utm_source=demo");
      expect(ordinary).not.toContain(ROOM_OFFER_APPS);
      expect(ordinary).not.toContain("closed-offer");
    }
    // The closed case is named separately because it used to keep the demo
    // hook: the reset job returns early once the room closes.
    expect(closed.split(ROOM_OFFER).length - 1).toBe(1);

    // Cookies-off is a client-only branch and cannot be reached by static
    // rendering. Pin its Screen call, so it keeps the demo identity but omits
    // the disclosure while the rendered checks above all remain green.
    const source = readFileSync(new URL("../../src/components/screens/RoomPage.tsx", import.meta.url), "utf8");
    const cookieBranch = source.match(/if \(open && !cookiesOn\) \{([\s\S]*?)\r?\n  \}/)?.[1];
    expect(cookieBranch, "the cookies-off branch remains explicit").toBeDefined();
    expect(cookieBranch).toContain("<Screen participant compact={embed} meeting={embed} branded={room.branded} demo={demo} offer={offer}>");
    expect(cookieBranch).not.toContain("demoDisclosure");
  });

  it("keeps the disclosure when the demo has a logo key in the snapshot", () => {
    const demoPage = page({ demo: true, room: { ...room, logoKey: "logo.png" } });
    expect(demoPage).toContain("This demo resets every few hours.");
    expect(demoPage).not.toContain('alt="Organization logo"');
  });
});

describe("the browser offer experiment", () => {
  const answered: PublicSurvey = {
    id: "poll", kind: "choice", question: "Which topic?", mode: "single", status: "live",
    options: [{ id: "a", label: "Topic A", position: 0 }], mine: ["a"], disclosure: { state: "private" },
  };
  it.each(["today", "plugins"] as const)("uses %s in the footer and the answered survey, and once in a closed room", variant => {
    const options = { offer: variant };
    const open = page({ ...options, surveys: [answered] });
    const closed = page({ ...options, room: { ...room, status: "closed" } });
    expect(closed).not.toContain("/go/closed-");
    for (const [html, slots] of [[open, ["footer", "survey"]], [closed, ["footer"]]] as const) {
      expect(html).toContain(`data-room-offer="${variant}"`);
      for (const slot of slots) {
        const redirects = [...html.matchAll(new RegExp(`<a [^>]*href="/go/${slot}-([^"]+)"[^>]*target="_blank"[^>]*>`, "g"))];
        expect(redirects.map(match => match[1])).toEqual(variant === "today" ? ["askone"] : ["claude", "chatgpt"]);
      }
      expect(html.includes(ROOM_OFFER)).toBe(variant === "today");
    }
    expect(page({ ...options, surveys: [{ ...answered, mine: [] }] })).not.toContain("/go/survey-");
  });

  it("leaves branded rooms, the demo, meeting panels and wall outside the test", () => {
    const offer = "plugins" as const;
    const branded = page({ offer, room: { ...room, branded: true } });
    expect(branded).not.toContain("room-brand--cta");
    expect(branded).not.toContain("data-room-offer");
    for (const untracked of [page({ demo: true, offer }), page({ embed: true, offer }),
      renderToStaticMarkup(createElement(RoomBrand, { wall: true, variant: "plugins" }))]) {
      expect(untracked).toContain(ROOM_OFFER);
      expect(untracked).not.toContain("/go/");
      expect(untracked).not.toContain("data-room-offer");
    }
  });
});

describe("the room footer's offer", () => {
  const render = (props: Parameters<typeof RoomBrand>[0]) => renderToStaticMarkup(createElement(RoomBrand, props));

  it("is a link to the landing that opens in a new tab", () => {
    // The new tab is the requirement, not a nicety: a visitor part-way through
    // typing a question must not lose the room to read about us. The deleted
    // banner pinned this for the demo too; retain that claim on both footers.
    for (const demo of [false, true]) {
      const html = render({ demo, demoDisclosure: demo });
      expect(html).toMatch(/<a [^>]*target="_blank"[^>]*>/);
      expect(html).toContain('rel="noopener noreferrer"');
      expect(html).toContain(`href="/?utm_source=${demo ? "demo" : "room"}&amp;utm_medium=participant&amp;utm_campaign=loop&amp;utm_content=footer"`);
      expect(html).toContain(ROOM_OFFER);
    }
  });

  it("shows the admin the same offer without being the link", () => {
    // The preview sits in the organization's logo panel. It must look identical
    // — same classes, same words — and must not be clickable, because every
    // click on the real slot is counted and a host reading their own settings
    // is not an acquisition.
    const preview = render({ preview: true });
    expect(preview).toContain(ROOM_OFFER);
    expect(preview).toContain("room-brand__offer");
    expect(preview).not.toContain("<a ");
    expect(preview).not.toContain("utm_source");
  });

  it("is text inside a Zoom or Meet panel, whose webview cannot open the tab", () => {
    // Backlog 16 (owner, `2026-10-07`): the meeting audience view keeps the
    // slot and its words, as the wall does, with no anchor, no arrow promising
    // a new tab and no counted click. Read through the composed room screen
    // too, so RoomPage forwarding the flag is what is pinned, not only the
    // component; the demo flag must not bring its link back inside a meeting.
    const meeting = render({ meeting: true });
    expect(meeting).toContain(ROOM_OFFER_APPS);
    for (const html of [meeting, page({ embed: true }), page({ demo: true, embed: true })]) {
      expect(html).toContain(ROOM_OFFER);
      expect(html).toContain('class="room-brand room-brand--cta"');
      expect(html).toContain('<span class="room-brand__address">askone.org</span>');
      expect(html).not.toContain("utm_source");
      expect(html).not.toContain("↗");
      expect(html).not.toMatch(/<a [^>]*class="room-brand__offer"/);
    }
    expect(meeting).not.toContain("<a ");
    // The ordinary browser keeps the counted new-tab link.
    expect(page()).toMatch(/<a class="room-brand__offer" href="\/\?utm_source=room[^"]*" target="_blank"/);
    // The meeting picker is the other screen with the slot: it says so too.
    const picker = readFileSync(new URL("../../src/components/screens/EmbedSession.tsx", import.meta.url), "utf8");
    expect(picker).toContain("<Screen compact meeting participant={!stage && !code}>");
  });

  it("offers the address as text on the wall, which has nothing to tap", () => {
    const wall = render({ wall: true });
    expect(wall).toContain(ROOM_OFFER);
    expect(wall).not.toContain("<a ");
  });

  it("disappears entirely once the room is branded", () => {
    // Paying for branding is what removes our line, and the mutual exclusion
    // lives in the components rather than at the call sites so no surface can
    // show both (`RoomBrand` / `RoomLogo`).
    for (const wall of [false, true]) expect(render({ branded: true, wall })).toBe("");
  });
});

describe("the closed room and the survey invitation", () => {
  const poll: PublicSurvey = {
    id: "poll", kind: "choice", question: "Which topic?", mode: "single", status: "live",
    options: [{ id: "a", label: "Topic A", position: 0 }], mine: ["a"], disclosure: { state: "private" },
  };
  const closed = { ...room, status: "closed" as const };
  const tracking = "/?utm_source=room&amp;utm_medium=participant&amp;utm_campaign=loop&amp;utm_content=";

  /* L63 (owner, `2026-12-20`): the closed room's own card repeated the footer's offer right above it, so a
     closed room now carries the footer alone, in every version. */
  it("offers a closed room the footer alone", () => {
    for (const offer of [undefined, "today", "plugins"] as const) {
      const html = page({ room: closed, offer });
      expect(html).toContain("room-brand--cta");
      expect(html).not.toMatch(/closed-offer|Run your own Q&amp;A — free<|Create your room|utm_content=closed|\/go\/closed-/);
      expect(html.indexOf("room-brand--cta")).toBeGreaterThan(html.indexOf("The host stopped taking questions"));
    }
    expect(page({ room: closed })).toContain(ROOM_OFFER_APPS);
    expect(page({ room: closed }).split(ROOM_OFFER).length - 1).toBe(1);
  });

  it("shows a promotion in the answered participant's card only", () => {
    expect(page({ surveys: [{ ...poll, mine: [] }] })).not.toContain("survey__promo");
    expect(page({ surveys: [poll] })).toContain(`class="survey__promo" href="${tracking}survey" target="_blank"`);
    expect(page({ demo: true, surveys: [poll] })).not.toContain("survey__promo");
  });

  /* Round 1 (`2026-12-07`): the cards sit above the question field, so one
     invitation per answered survey pushed Ask down once per live survey. */
  it("offers once per page, on the first answered card", () => {
    const unanswered = { ...poll, id: "first", mine: [] };
    const html = page({ surveys: [unanswered, { ...poll, id: "second" }, { ...poll, id: "third" }] });
    expect(html.match(/class="survey__promo"/g)).toHaveLength(1);
  });

  it("uses the word-cloud receipt even though there are no selected options", () => {
    const cloud: PublicSurvey = {
      id: "cloud", kind: "word_cloud", question: "One word?", mode: null, status: "live",
      answered: false, disclosure: { state: "private" },
    };
    expect(page({ surveys: [cloud] })).not.toContain("survey__promo");
    expect(page({ surveys: [{ ...cloud, answered: true }] })).toContain(`href="${tracking}survey"`);
  });

  it.each([null, "logo.png"])("omits all promotions with a brand and logo key %s", logoKey => {
    const html = page({ room: { ...closed, branded: true, logoKey }, surveys: [{ ...poll, status: "closed", answerKey: null }] });
    expect(html).not.toMatch(/utm_content|survey__promo|closed-offer|room-brand--cta|href="\/(pricing|docs)"/);
    for (const label of ["Terms of Use", "Privacy", "Status", "Support"]) expect(html).toContain(label);
  });

  it("makes both new offers text inside a meeting panel", () => {
    const html = page({ embed: true, room: closed, surveys: [{ ...poll, status: "closed", answerKey: null }] });
    expect(html).toContain('<span class="survey__promo">');
    expect(html).toContain(ROOM_OFFER);
    expect(html).not.toContain("closed-offer");
    expect(html).not.toMatch(/utm_content|Create your room|↗/);
  });
});

describe("the public invitation and its footer slot", () => {
  const kit = parse(readFileSync(new URL("../../design/kit.css", import.meta.url), "utf8"));

  it("describes the invitation generically on Free and its absence on Premium", () => {
    const questions = renderToStaticMarkup(createElement(PlanQuestions));
    const cards = questions.split("</article>").map(card => card.replace(/<[^>]*>/g, " "));
    expect(cards.find(card => /on Free\?/.test(card))).toMatch(/Free rooms[^.]*audience[^.]*an AskOne invitation/i);
    expect(cards.find(card => /Premium add\?/.test(card))).toMatch(/rooms you open on Premium[^.]*no AskOne invitations/i);
    expect(questions).not.toContain(ROOM_OFFER);
    expect(questions).not.toMatch(/Claude|ChatGPT|plugins/i);
  });

  it("keeps the demo and ordinary copy in the same top-edged footer slot", () => {
    // The former banner needed its own gutter because it was a separate card.
    // The disclosure now belongs to the existing acquisition footer, and both
    // variants must keep that one outer class so the hairline and spacing do
    // not jump when an ordinary room happens to be the configured demo.
    for (const html of [
      renderToStaticMarkup(createElement(RoomBrand, {})),
      renderToStaticMarkup(createElement(RoomBrand, { demo: true })),
    ]) expect(html).toContain('class="room-brand room-brand--cta"');

    let top: string | null = null;
    kit.walkRules(".room-brand--cta", rule => {
      rule.walkDecls("border-top", declaration => { top = declaration.value; });
    });
    expect(top).toBe("1px solid var(--line)");
  });
});
