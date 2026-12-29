import { describe, expect, it } from "vitest";
import { normalizeJoinCode } from "@/lib/join-code";

describe("joining with a code", () => {
  it.each([".", " and ask", "., next", "!)", ", then ask", ".”"])("accepts a pasted invite ending in %j", suffix => {
    expect(normalizeJoinCode("Visit https://askone.org/r/ABC234" + suffix)).toBe("ABC234");
  });

  it.each([
    "team45", "  tea m45  ", "T E A M 4 5", "tea-m45", "Tea–M45",
    "https://askone.org/r/team45", "askone.org/r/TEAM45?x=1",
    "/r/tea-m45#top", "https://example.org/r/team45/projector",
  ])("takes just the upper-case code from %j", input => {
    expect(normalizeJoinCode(input)).toBe("TEAM45");
  });

  it.each(["tea", "team456", "", "  ", "tea!45", "team_45", "/r/", "/r/team456?x=1", "/r/tea!45"])(
    "refuses %j without truncating it or discarding junk", input => {
      expect(normalizeJoinCode(input)).toBeNull();
    },
  );
});
