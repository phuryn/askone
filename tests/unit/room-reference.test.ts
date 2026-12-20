import { describe, expect, it, vi } from "vitest";
import { parseRoomReference } from "@/lib/room-reference";

vi.mock("server-only", () => ({}));

describe("room references", () => {
  it.each([
    "K7Q2MX", " k7q2mx ", "https://askone.org/r/K7Q2MX",
    "https://askone.org/r/k7q2mx/", "https://askone.org/r/K7Q2MX?sort=recent",
    "https://askone.org/r/K7Q2MX/projector", "http://dev.example.org/r/k7q2mx/?x=1#top",
    "https://another.example/r/K7Q2MX", "  HTTPS://askone.org/r/K7Q2MX  ",
    "askone.org/r/K7Q2MX", "dev.example.org/r/k7q2mx/", "www.askone.org/r/K7Q2MX?x=1", "localhost.test:3000/r/K7Q2MX",
  ])("extracts a room code from %j", reference => {
    expect(parseRoomReference(reference)).toEqual({ ok: true, code: "K7Q2MX" });
  });

  it.each([
    "", "ABC", "ABCDEFG", "K7Q-MX", "askone/r/K7Q2MX", "/r/K7Q2MX", "askone.org/K7Q2MX", "askone.org /r/K7Q2MX", "K7Q2MX/",
    "https://askone.org/r/K7Q2M", "https://askone.org/r/K7Q2MXX", "https://askone.org/other/r/K7Q2MX",
    "https://askone.org/?next=/r/K7Q2MX", "https://askone.org/r/%4B7Q2MX",
    "ftp://askone.org/r/K7Q2MX", "https://", "https:///r/K7Q2MX", "not a link", null, 123456,
  ])("refuses %j with a reason", reference => {
    expect(parseRoomReference(reference)).toMatchObject({ ok: false, reason: "invalid_room", error: expect.any(String) });
  });
});
