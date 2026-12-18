import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { commentAvailability, inHeldOrder, queueOrder, reconcileDecision, snapshotIncludes, type RowDecision } from "@/lib/console-moderation";
import { aiReviewCopy, aiSwitchCopy } from "@/lib/moderation-copy";
import { rankQuestions } from "@/lib/question-order";
import type { Question } from "@/lib/rooms";
import { QuestionAnswer } from "@/components/screens/QuestionAnswer";

vi.mock("@/app/actions", () => ({ saveQuestionAnswer: vi.fn() }));

function question(id: string, status: Question["status"] = "pending", votes = 1): Question {
  return {
    id, status, votes, text: id, answer: null, answeredAt: null, pinned: false, byName: null,
    mine: false, voted: false, createdAt: "2026-12-13T10:00:00Z", participantId: null,
  };
}

describe("console holds and per-question receipts", () => {
  it.each(["top", "recent"] as const)("partitions only closed %s, holding the boundary and actions through a change", sort => {
    const ranked = rankQuestions([
      question("pending"), { ...question("pin", "approved"), pinned: true },
      { ...question("new", "approved", 9), createdAt: "2026-12-13T11:00:00Z" },
      question("low", "approved"),
    ], sort, true);
    const waiting = new Set(["new", "low"]);
    const ids = (order: ReturnType<typeof queueOrder>) => order.main.map(row => row.question.id);
    expect(ids(queueOrder(ranked, waiting, false, null))).toEqual(ranked.map(q => q.id));
    const closed = queueOrder(ranked, waiting, true, null);
    expect(ids(closed)).toEqual(["new", "low", "pending", "pin"]);
    const changed = new Set(["pin"]);
    const polled = queueOrder(ranked, changed, true, closed);
    expect(ids(polled)).toEqual(ids(closed));
    expect(polled.waiting).toEqual(waiting);
    expect(ids(queueOrder(ranked, changed, true, null))).toEqual(sort === "top"
      ? ["pin", "pending", "new", "low"] : ["pin", "new", "pending", "low"]);
  });

  it("holds the original positions through a pending approval or an open editor and releases to the current rank", () => {
    const a = question("first", "pending");
    const b = question("editor", "approved", 2);
    const c = question("third", "approved", 1);
    const hold = [a, b, c].map(row => ({ question: row, minHeight: 110 }));
    const changed = rankQuestions([{ ...a, status: "approved" }, b, { ...c, votes: 5 }], "top");
    expect(inHeldOrder(hold, changed).map(row => [row.question.id, row.question.status, row.question.votes]))
      .toEqual([["first", "approved", 1], ["editor", "approved", 2], ["third", "approved", 5]]);
    expect(inHeldOrder(hold, changed.filter(row => row.id !== b.id))[1]).toEqual(hold[1]);
    expect(inHeldOrder(null, changed).map(row => row.question.id)).toEqual(["third", "editor", "first"]);
  });

  it("keeps a later approval through an older render and treats each receipt independently", () => {
    const first = question("first");
    const second = question("second");
    const A: RowDecision = { before: first, decision: "approve", phase: "committed", transaction: "101" };
    const B: RowDecision = { before: second, decision: "approve", phase: "committed", transaction: "103" };
    expect(reconcileDecision(A, { ...first, status: "answered" }, "99:104:103")?.status).toBe("answered");
    expect(reconcileDecision(B, { ...second, votes: 4 }, "99:104:103")).toMatchObject({ status: "approved", votes: 4 });
    expect(reconcileDecision(B, undefined, "99:105:")).toBeUndefined();
    expect(snapshotIncludes("9007199254740991:9007199254740994:", "9007199254740993")).toBe(true);
    expect(snapshotIncludes("99:103:", "103")).toBe(false);
  });

  it("uses the actual row after refusal, and protects a successful Undo from a stale approval render", () => {
    const waiting = question("refused");
    const row: RowDecision = { before: waiting, decision: "approve", phase: "failed", error: "That question has already moved on." };
    expect(reconcileDecision(row, waiting, null)?.status).toBe("pending");
    expect(reconcileDecision(row, undefined, "99:104:")).toBeUndefined();
    const stale = { ...waiting, status: "approved" as const, votes: 4 };
    expect(reconcileDecision({ ...row, phase: "undone", transaction: "102" }, stale, "99:102:"))
      .toMatchObject({ status: "pending", votes: 4 });
  });
});

it.each([
  ["approved", true, null],
  ["answered", true, "was marked answered"],
  ["hidden", false, "was hidden"],
  ["pending", false, "was sent back"],
  ["deleted", false, "was deleted"],
  ["checking", false, "Checking what happened"],
] as const)("keeps the editor and reflects whether Save works after %s", (status, canSave, message) => {
  const result = commentAvailability(status, false);
  expect(result.canSave).toBe(canSave);
  if (message) expect(result.note).toContain(message);
  else expect(result.note).toBeNull();
  const html = renderToStaticMarkup(createElement(QuestionAnswer, {
    code: "ABC123", questionId: "q", body: "A draft to keep", answered: status === "answered", editing: true,
    startedAnswered: false, currentStatus: status,
  }));
  expect(html).toMatch(/<textarea[^>]*>A draft to keep<\/textarea>/);
  const submit = html.match(/<button[^>]+type="submit"[^>]*>/)?.[0];
  expect(submit).toBeDefined();
  expect(submit?.includes("disabled")).toBe(!canSave);
  expect(html.includes("Save and mark answered")).toBe(status === "approved");
});

it("names eligible waiting questions in the confirmation and omits the waiting count when it is zero", () => {
  expect(aiSwitchCopy(12)).toBe("AI will now review the 12 questions waiting for you, and every new question. Questions it accepts appear for everyone, including on the projector. It hides abuse and spam. Anything it isn't sure about keeps waiting for you.");
  expect(aiSwitchCopy(1)).toContain("the 1 question waiting for you");
  expect(aiSwitchCopy(0)).toMatch(/^AI will now review every new question\. Questions it accepts/);
  expect(aiSwitchCopy(0)).not.toContain("question waiting for you");
});

it("reports the remaining review from counts and clears the line when no work remains", () => {
  expect(aiReviewCopy({ total: 12, remaining: 7 }))
    .toBe("AI review: 5 of 12 waiting questions done. Anything AI can't review keeps waiting for you.");
  expect(aiReviewCopy({ total: 1, remaining: 1 })).toContain("0 of 1 waiting question done.");
  expect(aiReviewCopy({ total: 12, remaining: 0 })).toBeNull();
});
