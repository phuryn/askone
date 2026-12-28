import { describe, expect, it, vi } from "vitest";

/* `/docs/open-a-room`. The plan figures must be the enforced ones, so the plan
 * module is replaced with deliberately odd allowances, as
 * `marketing-pricing.test.ts` does: a page that typed "1 active room" by hand
 * would still pass against the real values and fail here. */
const plan = vi.hoisted(() => ({
  FREE: { planName: "Free", activeRoomLimit: 3, participantCap: 275, aiQuestionLimit: 1, branding: false },
  PREMIUM: { planName: "Premium", activeRoomLimit: 12, participantCap: 2500, aiQuestionLimit: 1, branding: true },
}));
vi.mock("@/lib/plan", () => plan);

import OpenARoomPage from "@/app/docs/open-a-room/page";
import { MAX_PREPARED_ROOMS, MAX_ROOM_NAME } from "@/lib/limits";
import { MODERATION_CHOICES } from "@/lib/moderation-copy";
import { ORGANIZATION_CLOSED_RETENTION_DAYS } from "@/lib/organization-retention";
import { DEFAULT_ROOM_NAME } from "@/lib/room-request";
import { FREE_ROOM_SLOT } from "@/lib/room-schedule";
import { ROOM_ACTIONS } from "@/components/screens/room-actions";
import { bolded, links, markup, normalise, source, text } from "./support/docs";

const html = markup(OpenARoomPage);
const guide = text(html);

// The public bar's labels live in the navigation component SiteNav renders (Phase 015 stage 4).
const SITE_NAV = source("src/components/kit/PublicNav.tsx");
const OPEN_ROOM_FORM = source("src/components/screens/OpenRoomForm.tsx");
const HOST_ROOMS = source("src/components/screens/HostRooms.tsx");
const HOST_ROOM = source("src/components/screens/HostRoom.tsx");
const ROOM_ACTIONS_SOURCE = source("src/components/screens/room-actions.ts");

/** Every control the guide names in bold, beside the file that renders it. */
const QUOTED: ReadonlyArray<readonly [string, string]> = [
  ["Start free", SITE_NAV],
  ["Sign in", SITE_NAV],
  ["Rooms", OPEN_ROOM_FORM],
  ["Live", HOST_ROOMS],
  ["Upcoming", HOST_ROOMS],
  ["Closed until next session", HOST_ROOMS],
  ["Past", HOST_ROOMS],
  ["New room", source("src/lib/room-copy.ts")],
  ["Name", OPEN_ROOM_FORM],
  ["Starts (optional)", OPEN_ROOM_FORM],
  ["Moderation", OPEN_ROOM_FORM],
  ["Votes per person", source("src/lib/room-discussion.ts")],
  ["Time for each question", source("src/lib/room-discussion.ts")],
  ["Open now", OPEN_ROOM_FORM],
  ["Save as upcoming", OPEN_ROOM_FORM],
  ["Room settings", source("src/lib/room-copy.ts")],
  ["Next session", source("src/components/screens/NextSessionPanel.tsx")],
  ["Open the room by itself at this time", source("src/lib/room-schedule.ts")],
  ["Carry over unanswered questions", source("src/components/screens/NextSessionPanel.tsx")],
  ["Earlier", HOST_ROOM],
  ["Settings", HOST_ROOM],
  ["Delete room", ROOM_ACTIONS_SOURCE],
];
/** Bold that is not a control: plan names and the moderation options, each
 *  checked against its own source below. */
const EMPHASIS = ["Free", "Premium", "…", ...MODERATION_CHOICES.map(choice => choice.title)];

describe("the Open a room guide quotes controls the product renders", () => {
  it.each(QUOTED)("still renders %j", (quoted, file) => {
    expect(guide).toContain(quoted);
    expect(normalise(file)).toContain(quoted);
  });

  it("pins every bold phrase, so a new control name cannot arrive unchecked", () => {
    const pinned = new Set([...QUOTED.map(([quoted]) => quoted), ...EMPHASIS]);
    expect(bolded(html).length).toBeGreaterThan(QUOTED.length);
    expect(bolded(html).filter(phrase => !pinned.has(phrase))).toEqual([]);
  });

  it("names the console's Open now, the prepared room's own action", () => {
    expect(ROOM_ACTIONS.find(action => action.id === "open")?.label).toBe("Open now");
    expect(ROOM_ACTIONS.find(action => action.id === "delete")?.statuses).toEqual(["prepared"]);
    expect(guide).toContain("Only upcoming rooms can be deleted.");
  });
});

describe("the Open a room guide states the enforced facts", () => {
  it("derives the active room limits from the plan module", () => {
    expect(guide).toContain("Free : 3 active rooms at a time.");
    expect(guide).toContain("Premium : up to 12 active rooms at a time.");
    expect(guide).not.toMatch(/\b1 active room\b|\b10 active rooms\b/);
  });

  it("states the name limit, the blank-name default and the upcoming-room allowance", () => {
    expect(guide).toContain(`in up to ${MAX_ROOM_NAME} characters`);
    expect(guide).toContain(`the room is called "${DEFAULT_ROOM_NAME}"`);
    expect(guide).toContain(`up to ${MAX_PREPARED_ROOMS} upcoming rooms`);
  });

  it("offers the three moderation choices in the product's own words, with AI as the default", () => {
    for (const choice of MODERATION_CHOICES) expect(guide).toContain(`${choice.title} — ${normalise(choice.hint)}`);
    expect(OPEN_ROOM_FORM).toContain('useState<ModerationMode>("ai")');
    expect(guide).toContain("AI moderation is selected for you");
  });

  it("explains where to edit and share the saved date and how to open the room", () => {
    expect(guide).toMatch(/Next session.*upcoming, live or closed room to set its date and repeat.*copy the invite or add it to a calendar/);
    expect(guide).not.toMatch(/deleted before a manual session|deletion date instead of the invite/);
    expect(guide).toContain(normalise(FREE_ROOM_SLOT));
    expect(guide).toContain("The room opens on the first visit at or after the start time.");
    expect(guide).toContain("Opening the room link, the public or presenter wall, the console or your organization's Rooms page counts as a visit.");
    expect(guide).not.toContain("Once a slot is free");
    expect(guide).toContain("A downgrade leaves active rooms and their schedules alone.");
    expect(guide).toContain("stop another room opening by itself and open yours in one step");
    expect(guide).toContain("It keeps its date.");
    expect(guide).not.toContain("you'll see when it will be deleted");
    expect(guide).toContain("turn opening by itself back on under Next session");
    expect(guide).not.toMatch(/Missed repeats|days start at the next scheduled time|later session scheduled/);
    expect(guide).toContain(`A closed room is deleted automatically ${ORGANIZATION_CLOSED_RETENTION_DAYS} days after it closes.`);
    expect(guide).not.toContain("A room is one session's Q&A");
    expect(OPEN_ROOM_FORM).toContain("UPCOMING_HINT");
    expect(source("src/lib/room-schedule.ts")).toContain("The room opens by itself at that time.");
  });

  it("only points to Earlier when questions remain there", () => {
    expect(guide).toContain("With carry-over on, approved and waiting questions move to the next session.");
    expect(guide).toContain("They keep their votes, comments, pins and original times.");
    expect(guide).toContain("Answered and hidden questions stay in the previous session.");
    expect(guide).toContain("With carry-over off, the next session starts with an empty list.");
    expect(guide).toContain("Earlier appears only if a past session has questions you can see.");
    expect(guide).not.toContain("Open Earlier to read past questions");
  });

  it("links the guides it hands off to", () => {
    for (const href of ["/docs/moderation", "/docs/invite-participants", "/docs/zoom", "/docs/chatgpt", "/pricing"]) {
      expect(links(html)).toContain(href);
    }
  });
});
