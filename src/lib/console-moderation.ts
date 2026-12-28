import type { Question } from "./rooms";

export type ConsoleDecision = "approve" | "reject" | "recover";
export type ModerationReceipt = { token: string; transaction: string };
export type RowDecision = {
  before: Question;
  decision: ConsoleDecision | "answer";
  phase: "writing" | "committed" | "undoing" | "undone" | "failed" | "undo-failed";
  receipt?: ModerationReceipt;
  transaction?: string;
  until?: number;
  error?: string;
};

/** PostgreSQL's snapshot excludes transactions that were still in progress
 * when the page began reading, even if they already had a transaction ID. */
export function snapshotIncludes(snapshot: string | null, transaction?: string): boolean {
  if (!snapshot || !transaction) return false;
  const [, next, active] = snapshot.split(":");
  return BigInt(transaction) < BigInt(next) && !active.split(",").includes(transaction);
}

export function reconcileDecision(row: RowDecision, current: Question | undefined, snapshot: string | null) {
  if (row.phase === "failed") return current;
  if (row.phase === "undo-failed" || snapshotIncludes(snapshot, row.transaction)) return current;
  const base = current ?? row.before;
  if (row.phase === "undone" || row.phase === "undoing") {
    return { ...base, status: row.before.status, pinned: row.before.pinned, moderationSource: row.before.moderationSource };
  }
  return { ...base, status: row.decision === "reject" ? "hidden" : row.decision === "answer" ? "answered" : "approved",
    moderationSource: "person", pinned: false } satisfies Question;
}

export type HeldRow = { question: Question; minHeight?: number };
export type QueueOrder = { main: HeldRow[]; waiting: ReadonlySet<string> };

/** Partition the already ranked page, never the cursor. Hold the divider and
 * action order with the rows, while the chips reflect the latest page. */
export function queueOrder(ranked: Question[], waiting: ReadonlySet<string>, closed: boolean, hold: QueueOrder | null): QueueOrder {
  if (hold) return { main: inHeldOrder(hold.main, ranked), waiting: hold.waiting };
  const rows = closed && waiting.size
    ? [...ranked.filter(q => waiting.has(q.id)), ...ranked.filter(q => !waiting.has(q.id))]
    : ranked;
  return { main: inHeldOrder(null, rows), waiting };
}
export type HeldQuestionState = Pick<Question, "id" | "status" | "pinned" | "votes" | "answer" | "answeredAt" | "moderationSource">;

export function commentAvailability(status: Question["status"] | "deleted" | "checking", startedAnswered: boolean) {
  switch (status) {
    case "approved": return { canSave: true, note: null };
    case "answered": return {
      canSave: true, note: startedAnswered ? null : "This question was marked answered. You can still save your comment.",
    };
    case "checking": return { canSave: false, note: "Checking what happened to this question. You can still copy your draft." };
    case "hidden": return { canSave: false, note: "This question was hidden. You can’t save the comment, but you can copy your draft." };
    case "pending": return { canSave: false, note: "This question was sent back. You can’t save the comment while it’s waiting, but you can copy your draft." };
    case "deleted": return { canSave: false, note: "This question was deleted. You can’t save the comment, but you can copy your draft." };
  }
}

export function inHeldOrder(held: readonly HeldRow[] | null, ranked: Question[]): HeldRow[] {
  if (!held) return ranked.map(question => ({ question }));
  const current = new Map(ranked.map(question => [question.id, question]));
  return held.map(row => ({ ...row, question: current.get(row.question.id) ?? row.question }));
}
