import { describe, expect, it } from "vitest";
import { normalizeJoinCode } from "@/lib/join-code";
import { sessionCalendar } from "@/lib/session-calendar";
import { nextSessionHint, sessionInvite } from "@/lib/room-schedule";

const code = "ABC234";
const url = `https://askone.org/r/${code}`;
const startsAt = "2027-01-08T09:00:00Z";
const startsTz = "Europe/Warsaw";
const name = "Planning";

describe("session sharing", () => {
  it("uses the saved wall time, repeat, code and link in the invite", () => {
    expect(sessionInvite(name, code, url, startsAt, startsTz, "2weeks")).toBe(
      "Planning: every second Friday at 10:00 (Europe/Warsaw), next on Friday, January 8, 2027. " +
      "Ask and vote from your phone at askone.org/r/ABC234, or go to askone.org/join and enter ABC234. No account needed.",
    );
    expect(nextSessionHint({ startsAt, startsTz, repeat: "2weeks", autoOpen: true, carryOver: false }))
      .toBe("Fri, Jan 8, 10:00 · every 2 weeks · opens by itself");
  });

  it("sends people with only the code to the same deployment as the room link", () => {
    expect(sessionInvite(name, code, "http://localhost:3101/r/ABC234", startsAt, startsTz, "none"))
      .toContain("go to localhost:3101/join and enter ABC234.");
  });

  it("finds the room link if someone pastes the whole invite", () => {
    expect(normalizeJoinCode(sessionInvite(name, code, url, startsAt, startsTz, "none"))).toBe(code);
  });

  it("includes the zone and escapes and folds a room name as one calendar property", () => {
    const file = sessionCalendar({ code, url, startsAt, startsTz, repeat: "week",
      name: `R&D; 🗓️,${"ą".repeat(44)}\r\nATTENDEE:injected` });
    expect(file).toContain("BEGIN:VTIMEZONE\r\nTZID:Europe/Warsaw");
    expect(file).toContain("RRULE:FREQ=WEEKLY;INTERVAL=1");
    expect(file).toContain("DTSTART;TZID=Europe/Warsaw:20270108T100000");
    expect(file).not.toContain("\r\nATTENDEE:");
    expect(file.replaceAll("\r\n ", "")).toContain(`SUMMARY:R&D\\; 🗓️\\,${"ą".repeat(44)}\\nATTENDEE:injected`);
    for (const line of file.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  });

  it("writes one-off dates without a recurrence and keeps a stored later autumn occurrence", () => {
    const one = sessionCalendar({ code, url, startsAt, startsTz: "UTC", repeat: "none", name });
    expect(one).toContain("DTSTART:20270108T090000Z");
    expect(one).not.toContain("RRULE:");
    const later = sessionCalendar({ code, url, startsAt: "2026-10-25T01:30:00Z", startsTz, repeat: "week", name });
    expect(later).toContain("EXDATE;TZID=Europe/Warsaw:20261025T023000");
    expect(later).toContain("RDATE:20261025T013000Z");
  });
});
