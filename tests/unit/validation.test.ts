import { describe, expect, it } from "vitest";
import {
  MAX_QUESTION,
  MAX_QUESTION_ANSWER,
  MAX_ROOM_DESCRIPTION,
  displayName,
  questionBody,
  questionAnswer,
  roomCode,
  roomDescription,
  roomName,
  roomSchedule,
  surveyText,
} from "@/lib/validation";

/* Shape validation (`AGENTS.md § 1.2`). What this pins: the limits the database
   also checks, plus the distinction between visible text and format controls.
   Escaping belongs to rendering. */

it("applies the text limits after removing hidden controls and refuses invisible-only input", () => {
  expect(questionBody.parse("x".repeat(300) + "\u200b")).toBe("x".repeat(300));
  expect(displayName.parse("x".repeat(24) + "\u200b")).toBe("x".repeat(24));
  expect(surveyText.parse("x".repeat(40) + "\u202e")).toBe("x".repeat(40));
  for (const schema of [questionBody, displayName, surveyText, roomName, roomDescription]) {
    for (const value of ["\u200b\u202e\u2069", " \u200d ", "\ufeff", "\u034f\ufe0f"]) {
      expect(schema.safeParse(value).success).toBe(false);
    }
  }
});

it.each([
  ["C0", "\u0000\u0007\u001b"],
  ["C1 and DEL", "\u007f\u0085\u009b"],
  ["vertical tab and form feed", "\u000b\u000c"],
])("removes %s controls before measuring visible text and refuses control-only input", (_kind, controls) => {
  for (const schema of [questionBody, displayName, surveyText, roomName, roomDescription, questionAnswer]) {
    expect(schema.parse(`A${controls}b`)).toBe("Ab");
    expect(schema.safeParse(` ${controls} `).success).toBe(false);
  }
});

it("keeps multiline fields with LF line endings and spaces in place of tabs", () => {
  for (const schema of [roomDescription, questionAnswer]) {
    expect(schema.parse("First\tline\r\nSecond line\rThird line\nFourth line"))
      .toBe("First line\nSecond line\nThird line\nFourth line");
    expect(schema.parse("\t\r\n")).toBeNull();
  }
});

it("preserves spelling, width, letter shaping and emoji while removing directional and spacing controls", () => {
  const content = "Łoś Україна Ａﬃ می‌روم 👩🏽‍💻";
  expect(questionBody.parse(`\u2067${content}\u202e\u00ad\u2069`)).toBe(content);
  expect(displayName.parse("Za\u200bwada \u200d")).toBe("Zawada");
  expect(roomDescription.parse("Polski\u2066\nУкраїнська\u2069")).toBe("Polski\nУкраїнська");
});

describe("a question", () => {
  it("takes 1 to 300 characters, trimmed", () => {
    expect(questionBody.parse("  How do you rank a roadmap?  ")).toBe(
      "How do you rank a roadmap?",
    );
    expect(questionBody.safeParse("x".repeat(MAX_QUESTION)).success).toBe(true);
    expect(questionBody.safeParse("x".repeat(MAX_QUESTION + 1)).success).toBe(false);
    expect(questionBody.safeParse("   ").success).toBe(false);
    expect(questionBody.safeParse("").success).toBe(false);
  });

  it("keeps markup as the text it is", () => {
    const attack = "<script>alert(1)</script>";
    expect(questionBody.parse(attack)).toBe(attack);
    expect(questionBody.parse("</p><img src=x onerror=alert(1)>")).toBe(
      "</p><img src=x onerror=alert(1)>",
    );
  });
});

describe("a host comment", () => {
  it("takes plain multi-line text through 1000 characters and maps empty to no answer", () => {
    expect(questionAnswer.parse("  First line\nSecond line  ")).toBe("First line\nSecond line");
    expect(questionAnswer.parse("   ")).toBeNull();
    expect(questionAnswer.safeParse("x".repeat(MAX_QUESTION_ANSWER)).success).toBe(true);
    expect(questionAnswer.safeParse("x".repeat(MAX_QUESTION_ANSWER + 1)).success).toBe(false);
  });

  it("keeps markup as text for React to escape", () => {
    expect(questionAnswer.parse("<script>alert(1)</script>")).toBe("<script>alert(1)</script>");
  });
});

describe("a display name", () => {
  it("is at most 24 characters, and empty means guest", () => {
    expect(displayName.parse("Marta")).toBe("Marta");
    expect(displayName.parse("   ")).toBeNull();
    expect(displayName.safeParse("x".repeat(25)).success).toBe(false);
  });
});

describe("a room", () => {
  it("canonicalizes Starts zones and uses compatible DST conversion", () => {
    expect(roomSchedule.parse({ startsAt: "2026-03-29T02:30", startsTz: "europe/warsaw" }))
      .toEqual({ startsAt: "2026-03-29T01:30:00.000Z", startsTz: "Europe/Warsaw" });
    expect(roomSchedule.parse({ startsAt: "2026-10-25T02:30", startsTz: "Europe/Warsaw" }))
      .toEqual({ startsAt: "2026-10-25T00:30:00.000Z", startsTz: "Europe/Warsaw" });
    expect(roomSchedule.parse({ startsAt: "2026-09-16T12:00", startsTz: "UTC" }))
      .toEqual({ startsAt: "2026-09-16T12:00:00.000Z", startsTz: "UTC" });
    expect(roomSchedule.parse({ startsAt: "", startsTz: "Europe/Warsaw" }))
      .toEqual({ startsAt: null, startsTz: null });
  });

  it.each([
    { startsAt: "2026-02-30T12:00", startsTz: "Europe/Warsaw" },
    { startsAt: "2026-09-16T12:00", startsTz: "not-a-zone" },
    { startsAt: "2026-09-16T12:00", startsTz: "" },
    { startsAt: "2026-09-16T12:00Z", startsTz: "UTC" },
    { startsAt: "2026-09-16T12:00", startsTz: "x".repeat(65) },
  ])("refuses invalid Starts metadata $startsAt / $startsTz", value => {
    expect(roomSchedule.safeParse(value).success).toBe(false);
  });

  it("takes a name of at most 80 characters", () => {
    expect(roomName.parse(" Cohort 12 ")).toBe("Cohort 12");
    expect(roomName.safeParse("x".repeat(81)).success).toBe(false);
  });

  it("takes a six-character code, however it was typed", () => {
    expect(roomCode.parse("k7qm2p")).toBe("K7QM2P");
    expect(roomCode.parse(" K7QM2P ")).toBe("K7QM2P");
    expect(roomCode.safeParse("K7QM2").success).toBe(false);
    expect(roomCode.safeParse("K7QM2PX").success).toBe(false);
    expect(roomCode.safeParse("K7QM-P").success).toBe(false);
  });

  it("takes a description of multiple lines, and empty means none", () => {
    expect(roomDescription.parse("Line one\nLine two")).toBe("Line one\nLine two");
    expect(roomDescription.parse("  Trimmed at the ends  \n")).toBe("Trimmed at the ends");
    expect(roomDescription.parse("")).toBeNull();
    expect(roomDescription.parse("   ")).toBeNull();
    expect(roomDescription.safeParse("x".repeat(MAX_ROOM_DESCRIPTION)).success).toBe(true);
    expect(roomDescription.safeParse("x".repeat(MAX_ROOM_DESCRIPTION + 1)).success).toBe(false);
  });

  it("keeps a description's markup as the text it is", () => {
    const attack = "<script>alert(1)</script>";
    expect(roomDescription.parse(attack)).toBe(attack);
  });
});
