import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ env: () => ({ APP_URL: "https://custom.example:8443" }) }));
import { hostQuestionAnswer, hostRoomName } from "@/lib/host-text";

describe("private AskOne links in public host text", () => {
  it.each([
    "https://askone.org/h/example",
    "HTTPS://CUSTOM.EXAMPLE:8443/K/example",
    "AskOne.Org/H/example",
    "//custom.example:8443/k/example",
    "Link:custom.example/k/example",
    "[Link](https://ASKONE.ORG/k/example)",
    "askone.org./h/example",
    "https://www.askone.org/h/example",
    "www.AskOne.org/k/example",
    "askone.org/\u202eh/example",
  ])("refuses %j after cleaning the field", text => {
    expect(hostRoomName.safeParse(text).success).toBe(false);
    expect(hostQuestionAnswer.safeParse(text).success).toBe(false);
  });

  it.each([
    "Use /h/ to look up this entry",
    "https://other.example/h/guide",
    "https://not-askone.org/k/guide",
    "https://askone.org.other.example/k/guide",
    "https://other.example/askone.org/k/guide",
    "https://askone.org/r/ABC234",
    "https://www.other.example/h/guide",
  ])("keeps ordinary text %j unchanged", text => {
    expect(hostRoomName.parse(text)).toBe(text);
    expect(hostQuestionAnswer.parse(text)).toBe(text);
  });
});
