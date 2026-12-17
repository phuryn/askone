import { describe, expect, it } from "vitest";
import { formatQuestionAge } from "@/lib/question-age";
import { rankQuestions } from "@/lib/question-order";
import type { Question } from "@/lib/rooms";

const now = Date.parse("2026-12-16T12:00:00Z");
const at = (elapsed: number) => new Date(now - elapsed).toISOString();
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

describe("question age", () => {
  it.each([
    [-2 * minute, "just now", "just now", "answered just now"],
    [0, "just now", "just now", "answered just now"],
    [minute - 1, "just now", "just now", "answered just now"],
    [minute, "1 min ago", "1 min", "answered 1 min ago"],
    [hour - 1, "59 min ago", "59 min", "answered 59 min ago"],
    [hour, "1 h ago", "1 h", "answered 1 h ago"],
    [day - 1, "23 h ago", "23 h", "answered 23 h ago"],
    [day, "1 d ago", "1 d", "answered 1 d ago"],
    [2 * day, "2 d ago", "2 d", "answered 2 d ago"],
  ])("formats elapsed milliseconds %i in each state", (elapsed, asked, waiting, answered) => {
    expect(formatQuestionAge(at(elapsed), now, "asked")).toBe(asked);
    expect(formatQuestionAge(at(elapsed), now, "waiting")).toBe(waiting);
    expect(formatQuestionAge(at(elapsed), now, "answered")).toBe(answered);
  });

  it("omits invalid timestamps", () => {
    expect(formatQuestionAge("", now, "answered")).toBeNull();
    expect(formatQuestionAge("unknown", now, "answered")).toBeNull();
  });
});

it("keeps Top moderation waiting rows oldest first without changing Recent or audience order", () => {
  function question(id: string, elapsed: number, status: Question["status"], votes: number): Question {
    return { id, text: id, createdAt: at(elapsed), status, votes, answeredAt: null, answer: null,
      byName: null, mine: false, participantId: null, pinned: false, voted: false };
  }
  const rows = [question("new", minute, "pending", 5), question("old", 5 * minute, "pending", 0),
    question("tie", 5 * minute, "pending", 4), question("open", 4 * minute, "approved", 20)];
  expect(rankQuestions(rows, "top", true).map(row => row.id)).toEqual(["old", "tie", "new", "open"]);
  expect(rankQuestions(rows, "recent", true).map(row => row.id)).toEqual(["new", "open", "old", "tie"]);
  expect(rankQuestions(rows, "top").map(row => row.id)).toEqual(["new", "tie", "old", "open"]);
});
