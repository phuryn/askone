import { describe, expect, it, vi } from "vitest";

import CloseARoomPage from "@/app/docs/close-a-room/page";
import PrivacyPage from "@/app/privacy/page";
import TermsPage from "@/app/terms/page";
import { ROOM_ACTIONS } from "@/components/screens/room-actions";
import { MAX_PREPARED_ROOMS } from "@/lib/limits";
import { ORGANIZATION_CLOSED_RETENTION_DAYS } from "@/lib/organization-retention";
import { ZOOM_CLOSED_RETENTION_SECONDS, ZOOM_OPEN_MAX_SECONDS } from "@/lib/zoom-policy";
import { bolded, links, markup, normalise, source, text } from "./support/docs";

/* `/docs/close-a-room`. Retention is the trap. Until L50 (`2026-12-11`),
 * organization rooms carried a 30-day date that nothing acted on, and this
 * guide was held to never promising an automatic deletion. The purge made that
 * promise true. The guide shares the base interval with both legal pages. */

const html = markup(CloseARoomPage);
const guide = text(html);
const ROOM_ACTIONS_SOURCE = source("src/components/screens/room-actions.ts");

const QUOTED: ReadonlyArray<readonly [string, string]> = [
  ["Close room", ROOM_ACTIONS_SOURCE],
  ["Reopen for participants", ROOM_ACTIONS_SOURCE],
  ["Duplicate", ROOM_ACTIONS_SOURCE],
  ["Delete room", ROOM_ACTIONS_SOURCE],
  ["Earlier", source("src/components/screens/HostRoom.tsx")],
  ["Move to the current session", source("src/components/screens/EarlierQuestions.tsx")],
  ["Report", source("src/components/screens/RoomReport.tsx")],
];

describe("the Closing guide quotes controls the product renders", () => {
  it.each(QUOTED)("still renders %j", (quoted, file) => {
    expect(guide).toContain(quoted);
    expect(normalise(file)).toContain(quoted);
  });

  it("pins every bold phrase", () => {
    // The durations in bold come from the shared retention statements.
    const pinned = new Set([...QUOTED.map(([quoted]) => quoted), "…", `${ORGANIZATION_CLOSED_RETENTION_DAYS} days after it closes`,
      `${ZOOM_OPEN_MAX_SECONDS / 3600} hours after it opens`, `${ZOOM_CLOSED_RETENTION_SECONDS / 86400} days after it closes`,
      "15 minutes", "Sign up to keep your rooms"]);
    expect(bolded(html).filter(phrase => !pinned.has(phrase))).toEqual([]);
  });

  it("matches each lifecycle claim to the action that implements it", () => {
    const action = (id: string) => ROOM_ACTIONS.find(entry => entry.id === id)!;
    expect(action("close").permission).toBe("room:manage");
    expect(guide).toContain("Only administrators can close a room.");
    expect(action("reopen").statuses).toEqual(["closed"]);
    expect(action("duplicate").statuses).toEqual(["prepared", "open", "closed"]);
    expect(guide).toContain("You can duplicate a room in any state");
    expect(guide).toContain(`counts toward your ${MAX_PREPARED_ROOMS} upcoming rooms`);
    expect(action("delete").statuses).toEqual(["prepared"]);
    expect(guide).toContain("Only upcoming rooms can be deleted from the console");
  });

  it("says closing keeps the room, as the close confirmation does", () => {
    expect(ROOM_ACTIONS_SOURCE).toContain("The questions and link stay, and you can reopen the room.");
    expect(guide).toContain("Closing does not delete the room, its questions or its survey results");
  });

  it("explains which visits can reopen the room", () => {
    expect(guide).toContain("The room reopens on the first visit at or after the start time.");
    expect(guide).toContain("Opening the room link, the public or presenter wall, the console or your organization's Rooms page counts as a visit.");
    expect(guide).not.toMatch(/Missed repeats|only the saved next session counts/);
  });

  it("explains what moves and when Earlier is available", () => {
    expect(guide).toContain("With carry-over on, approved and waiting questions move to the next session.");
    expect(guide).toContain("Move to the current session");
    expect(guide).toContain("They keep their votes, comments, pins and original times.");
    expect(guide).toContain("Answered and hidden questions stay in the previous session.");
    expect(guide).toContain("Earlier appears only if a past session has questions you can see.");
    expect(guide).not.toMatch(/Past questions and votes are in Earlier|Use Earlier for previous sessions/);
  });
});

describe("the Closing guide agrees with the legal pages about retention", () => {
  const privacy = text(markup(PrivacyPage));
  const terms = text(markup(TermsPage));
  const organization = guide.slice(guide.indexOf("Organization rooms"), guide.indexOf("Rooms started without an account"));

  it("shares the base deletion rule with both legal pages", () => {
    expect(organization.length).toBeGreaterThan(100);
    for (const page of [organization, privacy, terms]) {
      expect(page).toContain(`A closed room is deleted automatically ${ORGANIZATION_CLOSED_RETENTION_DAYS} days after it closes.`);
    }
    expect(organization).toContain(`${ORGANIZATION_CLOSED_RETENTION_DAYS} days after it closes`);
    expect(organization).toContain("export what you need before then.");
    // The admission this guide used to carry is gone from all three at once.
    for (const page of [organization, privacy, terms]) expect(page).not.toMatch(/not running yet/);
  });

  it("states the deletion clock wherever it says what closing keeps", () => {
    expect(guide).toContain(`A closed room is deleted automatically ${ORGANIZATION_CLOSED_RETENTION_DAYS} days after it closes.`);
    expect(guide).not.toMatch(/later session scheduled|never brings deletion forward|days start at the next scheduled time|Reopening cancels deletion/);
  });

  it("uses the shared statement for rooms started without an account", () => {
    expect(html).toContain('data-retention="anonymous-zoom"');
    expect(guide).toContain(`${ZOOM_OPEN_MAX_SECONDS / 3600} hours after it opens`);
    expect(guide).toContain(`${ZOOM_CLOSED_RETENTION_SECONDS / 86400} days after it closes`);
  });

  it("only tells the reader to ask where there is somewhere to ask", async () => {
    // Both branches rendered and pinned, as `docs-zoom.test.ts` does, so the
    // result never depends on what this machine's `.env` holds.
    const render = async (email: string) => {
      vi.resetModules();
      vi.stubEnv("NEXT_PUBLIC_LEGAL_CONTACT_EMAIL", email);
      const page = await import("@/app/docs/close-a-room/page");
      return text(markup(page.default));
    };
    try {
      const unconfigured = await render("");
      expect(unconfigured).toContain("Write to the postal address under Support and we will.");
      expect(unconfigured).toMatch(/Support .*HURYN Sp\. z o\.o\., ul\./); // the postal address is under Support
      expect(unconfigured).not.toContain("mailto:");
      const configured = await render("legal@example.test");
      expect(configured).toContain("Ask us at legal@example.test and we will.");
      expect(configured).not.toContain("Write to the postal address under Support");
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it("links the privacy policy and the results guide", () => {
    for (const href of ["/privacy", "/docs/survey-results", "/docs/zoom", "/docs/meet"]) expect(links(html)).toContain(href);
    // Keeping a temporary room is explained in the Zoom and Meet guides, under
    // the heading this guide names; until 2026-12-08 it pointed "below", at nothing.
    for (const guide of ["zoom", "meet"]) {
      expect(source(`src/app/docs/${guide}/page.tsx`)).toContain("<h3>Keeping your rooms in AskOne</h3>");
    }
  });
});
