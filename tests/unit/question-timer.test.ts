import { describe, expect, it, vi } from "vitest";
import { parseCursor } from "@/lib/feed";
import { anchorTimer, countdown, minuteHint, remainingMs, timeUntil, type TimedQuestion } from "@/lib/question-timer";
import { rankQuestions } from "@/lib/question-order";
import type { Question } from "@/lib/rooms";

describe("time on a question", () => {
  it.each([
    [600, "10 min left", "10:00"], [300, "5 min left", "5:00"], [272, "4 min left", "4:32"],
    [119, "1 min left", "1:59"], [60, "1 min left", "1:00"], [59, "Under a minute", "0:59"],
    [1, "Under a minute", "0:01"],
  ] as const)("shows %i seconds at phone and wall precision", (seconds, phone, wall) => {
    expect(minuteHint(seconds)).toBe(phone);
    expect(countdown(seconds)).toBe(wall);
  });

  it("uses the server interval, even across device clock corrections, and stays at zero", () => {
    const readAt = Date.parse("2026-12-28T10:00Z");
    const timer: TimedQuestion = { readAt, endsAt: readAt + 6500, questionId: "question", roundId: "round", state: "running" };
    const clock = vi.spyOn(Date, "now");
    try {
      clock.mockReturnValue(readAt + 300000);
      const first = anchorTimer("one:6500", remainingMs(timer), 100, null);
      expect(timeUntil(first.due, 100)).toBe(6500);
      clock.mockReturnValue(readAt - 300000);
      const delayed = anchorTimer(first.key, 5500, 1300, first);
      expect(timeUntil(delayed.due, 6599)).toBe(1);
      expect(timeUntil(delayed.due, 6600)).toBe(0);
      expect(timeUntil(delayed.due, 3600000)).toBe(0);
      expect(anchorTimer(first.key, 5000, 1300, first).due).toBe(6300);
      expect(anchorTimer("one:66500", 65000, 1300, first).due).toBe(66300);
      expect(anchorTimer("two:6500", 6500, 1300, first).due).toBe(7800);
      expect(remainingMs({ ...timer, state: "expired", keepGoing: 1, moveOn: 2 })).toBe(0);
    } finally { clock.mockRestore(); }
  });

  it("accepts just the extra Now bucket", () => {
    const cursor = (bucket: number) => JSON.stringify({ bucket, score: 0, pin: 1, time: "1", id: "00000000-0000-4000-8000-000000000001" });
    expect(parseCursor(cursor(-1))?.bucket).toBe(-1);
    expect(parseCursor(cursor(-2))).toBeNull();
  });

  it("promotes Now on Top even ahead of waiting questions, keeping Recent chronological", () => {
    const rows = ["now", "waiting", "pin", "popular"].map((id, i) => ({
      id, status: i === 1 ? "pending" : "approved", pinned: i === 2, votes: i, createdAt: String(i),
    })) as Question[];
    expect(rankQuestions(rows, "top", true, "now").map(q => q.id)).toEqual(["now", "waiting", "pin", "popular"]);
    expect(rankQuestions(rows, "recent", false, "now").map(q => q.id)).toEqual(["popular", "pin", "waiting", "now"]);
  });
});
