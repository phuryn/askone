import { expect, it } from "vitest";
import { votesLine } from "@/lib/room-discussion";

it("says how many votes to take back to be below a lowered limit", () => {
  expect(votesLine(3, 2)).toBe("3 votes each · 1 left");
  expect(votesLine(3, 3)).toBe("You've used your 3 votes. Tap one again to take it back.");
  expect(votesLine(1, 0)).toBe("1 vote each · 1 left");
  expect(votesLine(1, 1)).toBe("You've used your vote. Tap one again to take it back.");
  expect(votesLine(2, 4)).toBe("2 votes each. Take back 3 votes to vote for another question.");
});
