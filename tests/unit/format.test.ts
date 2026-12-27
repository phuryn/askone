import { describe, expect, it } from "vitest";
import { dayLabel, elapsedLabel, pluralLabel, purgeLabel } from "@/lib/format";
import { ORGANIZATION_CLOSED_RETENTION_DAYS } from "@/lib/organization-retention";

/* The counted values the instrument shows. `now` is a parameter, so these are
   not time-dependent and cannot flake. */

const NOW = new Date("2026-08-27T12:00:00Z");

describe("how long a room has been open", () => {
  it("counts completed minutes, then hours and minutes", () => {
    expect(elapsedLabel("2026-08-27T11:47:56Z", NOW)).toBe("12 min");
    expect(elapsedLabel("2026-08-27T11:59:59Z", NOW)).toBe("<1 min");
    expect(elapsedLabel("2026-08-27T10:29:00Z", NOW)).toBe("1 h 31 min");
  });

  it("never counts backwards", () => {
    expect(elapsedLabel("2026-08-27T12:00:30Z", NOW)).toBe("<1 min");
  });
});

describe("what a closed room says about itself", () => {
  it("names the day it closed", () => {
    expect(dayLabel("2026-08-21T09:00:00Z")).toBe("Aug 21");
  });

  it.each([
    [5, "deleted in 5 hours"],
    [25, "deleted in 1 day"],
    [1, "deleted in 1 hour"],
    [24, "deleted in 1 day"],
    [47.99, "deleted in 1 day"],
    [48, "deleted in 2 days"],
  ] as const)("never rounds up the time left to export (%s h)", (hours, expected) => {
    const deadline = new Date(NOW.getTime() + hours * 3_600_000);
    expect(purgeLabel(deadline.toISOString(), NOW)).toBe(expected);
  });

  it("never promises more time than remains just before each hour of the retention period", () => {
    const hour = 3_600_000;
    for (let h = 1; h <= ORGANIZATION_CLOSED_RETENTION_DAYS * 24; h++) {
      const remaining = h * hour - 1;
      const label = purgeLabel(new Date(NOW.getTime() + remaining).toISOString(), NOW);
      if (remaining < hour) {
        expect(label).toBe("due for deletion in under an hour");
        continue;
      }
      const match = label?.match(/^deleted in (\d+) (hour|day)s?$/);
      if (!match) throw new Error(`Unexpected countdown: ${label}`);
      const unit = match[2] === "day" ? 24 * hour : hour;
      const shown = Number(match[1]) * unit;
      expect(shown).toBeLessThanOrEqual(remaining);
      expect(shown + unit).toBeGreaterThan(remaining);
    }
  });

  it("counts down to the purge, and calls a passed date due rather than done", () => {
    expect(purgeLabel("2026-09-20T12:00:00Z", NOW)).toBe("deleted in 24 days");
    expect(purgeLabel("2026-08-27T12:00:00.001Z", NOW)).toBe("due for deletion in under an hour");
    // The screen rendering this still holds the room: the purge has not run yet.
    expect(purgeLabel("2026-08-27T12:00:00Z", NOW)).toBe("due for deletion");
    expect(purgeLabel("2026-08-26T12:00:00Z", NOW)).toBe("due for deletion");
    expect(purgeLabel(null, NOW)).toBeNull();
  });
});


describe("named room counts", () => {
  it("keeps one singular and zero or several plural", () => {
    for (const noun of ["question", "participant"]) {
      expect(pluralLabel(0, noun)).toBe(`${noun}s`);
      expect(pluralLabel(1, noun)).toBe(noun);
      expect(pluralLabel(2, noun)).toBe(`${noun}s`);
    }
    expect(elapsedLabel("2026-08-27T11:44:00Z", NOW)).toBe("16 min");
    expect(elapsedLabel("2026-08-27T11:00:00Z", NOW)).toBe("1 h 0 min");
  });
});
