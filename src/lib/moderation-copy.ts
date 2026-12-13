import type { ModerationMode } from "./rooms";
import { banTimeLeft } from "./ban";

export const NAME_MODERATION_REFUSAL = "That name wasn’t accepted. Try another.";
export const NAME_MODERATION_SANCTION = "That name breaks the rules. Naming is unavailable for 24 hours.";
export const NAME_MODERATION_BLOCKED = "Naming is unavailable because a name broke the rules.";

export const WORD_CLOUD_MODERATION_REFUSAL = "That response wasn’t accepted. Try a different word or phrase.";
export const WORD_CLOUD_SCREENING_RETRY = "Response screening is temporarily unavailable. Try again later.";

export function nameModerationBlockedMessage(expiresAt: string | null, now = new Date()): string {
  return expiresAt
    ? `${NAME_MODERATION_BLOCKED} You can add a name again ${banTimeLeft(expiresAt, now)}.`
    : `${NAME_MODERATION_BLOCKED} You can add a name again after the 24-hour block ends.`;
}

/* One copy of the three sentences a host chooses between, because there are two
   places to choose: the New room form and the room's own console. Two copies
   drift, and these are the only words that say what will happen to an
   audience's questions — `AGENTS.md § 1.6`: when a claim lives in two places,
   pin that they agree rather than pinning each alone.

   The order is the escalation ladder the owner asked for (`2026-09-21`) — no
   review, machine review, human review — not the order the enum happens to be
   declared in. */
export const MODERATION_CHOICES = [
  {
    mode: "none",
    title: "No moderation",
    hint: "Questions appear on the screen the moment they are asked.",
  },
  {
    mode: "ai",
    title: "AI moderation",
    badge: "Recommended",
    hint: "An AI reads every question first and hides abuse and spam. Anything it is unsure about waits for you.",
    more: {
      title: "What the AI checks",
      /* Written from the classifier's own criteria (`moderation-ai.ts`), and it
         has to keep saying the second paragraph: a host who believes the AI
         enforces topicality will choose it for the wrong reason and then read
         the room's off-topic questions as a failure. */
      body: [
        "It hides questions that are abusive, vulgar, hostile or harassing, advertising or spam, and empty noise — repeated characters, keyboard mashing, a string of digits.",
        "It never judges whether a question is on topic. That stays yours, and a room ranked by votes already sinks what nobody wants answered.",
        "When it is not confident, or a question uses a word from our short list of offensive words it is known to miss, the question waits for you instead of being hidden.",
      ],
    },
  },
  {
    mode: "manual",
    title: "Human moderation",
    hint: "Every question waits for you or a moderator before anyone sees it.",
  },
] as const satisfies readonly { mode: ModerationMode; title: string; hint: string; badge?: string;
  more?: { title: string; body: readonly string[] } }[];

/** The one-line statement of a room's current mode, for a caller who cannot
 *  change it and therefore never sees the chooser. */
export function moderationSummary(mode: ModerationMode): string {
  return MODERATION_CHOICES.find(choice => choice.mode === mode)?.hint ?? "";
}

/** The verb in the confirmation's primary button — "Use AI moderation". */
export function moderationVerb(mode: ModerationMode): string {
  return mode === "none" ? "no moderation" : mode === "manual" ? "human moderation" : "AI moderation";
}

export function aiSwitchCopy(count: number): string {
  const first = count === 0 ? "AI will now review every new question."
    : `AI will now review the ${count} ${count === 1 ? "question" : "questions"} waiting for you, and every new question.`;
  return `${first} Questions it accepts appear for everyone, including on the projector. It hides abuse and spam. Anything it isn't sure about keeps waiting for you.`;
}

export type AiReviewProgress = { batch: string; total: number; remaining: number };

export function aiReviewCopy({ total, remaining }: Pick<AiReviewProgress, "total" | "remaining">): string | null {
  if (remaining === 0) return null;
  return `AI review: ${total - remaining} of ${total} waiting ${total === 1 ? "question" : "questions"} done. Anything AI can't review keeps waiting for you.`;
}
