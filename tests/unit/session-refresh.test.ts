import { expect, it } from "vitest";
import { openingChanged, openingDelay } from "@/components/screens/use-wall-session-refresh";

const start = "2027-01-08T09:00:00Z";
it("detects adding, disabling and moving automatic opening, comparing instants", () => {
  expect(openingChanged(null, start)).toBe(true);
  expect(openingChanged(start, null)).toBe(true);
  expect(openingChanged(start, "2027-01-08T09:01:00Z")).toBe(true);
  expect(openingChanged(start, "2027-01-08T10:00:00+01:00")).toBe(false);
  expect(openingChanged(undefined, null)).toBe(false);
});

it("phones and walls wake at the planned time but back off after a due page read", () => {
  const due = Date.parse(start);
  expect(openingDelay(start, due - 1000)).toBeGreaterThanOrEqual(1300);
  expect(openingDelay(start, due - 1000)).toBeLessThan(1800);
  expect(openingDelay(start, due)).toBeGreaterThanOrEqual(30_000);
  expect(openingDelay(start, due + 60_000)).toBeGreaterThanOrEqual(30_000);
});
