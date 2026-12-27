export const PRESENTER_TRANSITIONS = {
  markAnswered: { from: "approved", to: "answered", notice: "Marked answered" },
  markUnanswered: { from: "answered", to: "approved", notice: "Marked unanswered" },
  sendBack: { from: "approved", to: "pending", notice: "Sent back" },
} as const;

export const PRESENTER_PIN_TRANSITIONS = {
  pin: { pinned: true, notice: "Pinned" },
  unpin: { pinned: false, notice: "Unpinned" },
} as const;

export const PRESENTER_ACTIONS = { ...PRESENTER_TRANSITIONS, ...PRESENTER_PIN_TRANSITIONS };
export type PresenterAction = keyof typeof PRESENTER_ACTIONS;
export type PresenterChange = { action: PresenterAction; questionId: string };
export type PresenterUndo = PresenterChange & { wasPinned: boolean };

export const PRESENTER_UNDO_MS = 8_000;
export const PRESENTER_POLL_MS = 5_000;
export const QUESTION_MOVED_ON = "That question has already moved on.";
export const EARLIER_QUESTION = "This question is from an earlier session.";
