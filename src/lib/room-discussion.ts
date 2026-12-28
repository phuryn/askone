export const LEAN_COFFEE = {
  href: "/rooms?new=1&preset=lean-coffee",
  votes: 3,
  minutes: 5,
} as const;

export type DiscussionSettings = { vote_limit: number | null; question_minutes: number | null };
export type DiscussionSetting = keyof DiscussionSettings;

export const discussionFields = {
  vote_limit: {
    label: "Votes per person", empty: "No limit", values: [1, 2, 3, 4, 5],
    hint: "Each person can vote for this many open questions at once. Votes come back when a question is answered. Lean Coffee uses 3.",
    detail: "Lowering it keeps votes already given.",
  },
  question_minutes: {
    label: "Time for each question", empty: "Off", values: [3, 5, 8, 10],
    hint: "Shows a countdown on the question you're discussing, and the minutes left on everyone's screen. You start each one from its question, on the room's page or the wall, and can choose a different time for it.",
    detail: "When time's up, people vote to keep going or move on. You decide.",
  },
};

/** Only the exact option values are accepted. An empty option clears the choice. */
export function discussionValue(setting: DiscussionSetting, raw: unknown) {
  return raw === "" ? null : discussionFields[setting].values.find(n => String(n) === raw);
}

export function votesEach(limit: number) {
  return `${limit} ${limit === 1 ? "vote" : "votes"} each`;
}

export function votesLine(limit: number, used: number) {
  if (used < limit) return `${votesEach(limit)} · ${limit - used} left`;
  if (used === limit) return `You've used your ${limit === 1 ? "vote" : limit + " votes"}. Tap one again to take it back.`;
  return `${votesEach(limit)}. Take back ${used - limit + 1} votes to vote for another question.`;
}
