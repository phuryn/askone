/** Public projection. The statement clock travels separately so that the
 * shared body and its ETag can stay unchanged during a countdown. */
export type QuestionTimer = {
  questionId: string;
  roundId: string;
  endsAt: number;
} & ({ state: "running" } | { state: "expired"; keepGoing: number; moveOn: number });

export type TimedQuestion = QuestionTimer & { readAt: number };
export type TimerVote = { roundId: string; keepGoing: boolean };
export type ConsoleTimer = {
  nextQuestionId: string | null;
  timer?: TimedQuestion;
  startedMinutes: number | null;
};

export type TimerCommand =
  | { action: "start"; minutes: number }
  | { action: "addMinute" | "stop" | "markAnswered" | "keepGoing" | "moveOn"; roundId: string };

export function publicTimer(timer?: QuestionTimer | null): QuestionTimer | undefined {
  if (!timer) return;
  const { questionId, roundId, endsAt } = timer;
  return timer.state === "expired"
    ? { questionId, roundId, endsAt, state: "expired", keepGoing: timer.keepGoing, moveOn: timer.moveOn }
    : { questionId, roundId, endsAt, state: "running" };
}

export function remainingMs(timer: TimedQuestion) {
  return timer.state === "expired" ? 0 : Math.max(0, timer.endsAt - timer.readAt);
}

export type TimerAnchor = { key: string; due: number };

/** Repeated samples can correct for delivery delay. Only a new deadline
 * (including +1 min) or a new round can move the countdown forward. */
export function anchorTimer(key: string, remaining: number, now: number, previous: TimerAnchor | null): TimerAnchor {
  return { key, due: Math.min(now + remaining, previous?.key === key ? previous.due : Infinity) };
}

export function timeUntil(due: number, now: number) {
  return Math.max(0, due - now);
}

export function countdown(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

export function minuteHint(seconds: number) {
  return seconds < 60 ? "Under a minute" : Math.floor(seconds / 60) + " min left";
}

export function timerCounts(timer: QuestionTimer) {
  const { keepGoing, moveOn } = timer.state === "expired" ? timer : { keepGoing: 0, moveOn: 0 };
  return { keepGoing, moveOn, tally: `${keepGoing} keep going · ${moveOn} move on` };
}
