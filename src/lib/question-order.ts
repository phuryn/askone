import type { Question } from "./rooms";
import type { FeedOptions } from "./feed";

export const QUESTION_PIN_LABELS = { top: "Up next", pinned: "Pinned" } as const;

/** Call with the first room-wide Top row, before a view filters or spends slots. */
export function topPinId(first: Pick<Question, "id" | "status" | "pinned"> | undefined): string | null {
  return first?.status === "approved" && first.pinned ? first.id : null;
}

export function questionPinLabel(
  question: Pick<Question, "id" | "status" | "pinned">, upNextId: string | null, open: boolean,
) {
  if (!question.pinned || question.status !== "approved") return null;
  return open && question.id === upNextId ? QUESTION_PIN_LABELS.top : QUESTION_PIN_LABELS.pinned;
}

/** Public rows and the member's audience view keep the same local ordering.
 * Stable ties retain the server's cursor order; this also ranks optimistic
 * public questions while their write is pending. */
export function rankQuestions(questions: Question[], sort: FeedOptions["sort"], oldestWaiting = false, nowId?: string): Question[] {
  const list = [...questions];
  if (sort === "recent") return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return list.sort((a, b) => {
    if (nowId) {
      const priority = Number(b.id === nowId) - Number(a.id === nowId);
      if (priority) return priority;
    }
    const aWaiting = a.status === "pending", bWaiting = b.status === "pending";
    if (aWaiting !== bWaiting) return aWaiting ? -1 : 1;
    if (aWaiting && oldestWaiting) return a.createdAt.localeCompare(b.createdAt);
    const aDone = a.status === "answered", bDone = b.status === "answered";
    if (aDone !== bDone) return aDone ? 1 : -1;
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.votes - a.votes;
  });
}
