import "server-only";
import { env } from "../env";
import { isLoopbackUrl } from "../env-schema";
import { createHash } from "node:crypto";
import { PostmarkTransport, type MailContent } from "./postmark";

export type AnswerMessage = {
  sendId: string;
  accountId: string;
  stopUrl: string;
  room: { name: string; code: string };
  questions: { id: string; question: string; answer: string; url: string; unpublished?: boolean; earlier?: boolean }[];
  answered: { count: number; url: string; earlierUrl?: string } | null;
};

export type Outcome =
  | { result: "accepted"; messageId: string }
  | { result: "refused" | "inactive" | "failed" | "missing" | "configuration" };

export interface AnswerTransport {
  send(message: AnswerMessage, signal: AbortSignal, authorize: () => Promise<boolean>): Promise<Outcome>;
}

// Request-scoped. Never keep a mailbox in process globals or log the inputs.
export class FakeAnswerTransport implements AnswerTransport {
  readonly messages: AnswerMessage[] = [];
  readonly reminders: { accountId: string; sendId: string; content: MailContent }[] = [];

  async deliver(accountId: string, sendId: string, content: MailContent, signal: AbortSignal): Promise<Outcome> {
    signal.throwIfAborted();
    this.reminders.push({ accountId, sendId, content });
    // Let Playwright check the request-scoped mailbox from the fake receipt
    // without saving an account ID or a stable identifier across messages.
    const proof = createHash("sha256").update(JSON.stringify([sendId, accountId, content])).digest("hex");
    return { result: "accepted", messageId: `fake-${this.reminders.length}-${proof}` };
  }

  async send(message: AnswerMessage, signal: AbortSignal, authorize: () => Promise<boolean>): Promise<Outcome> {
    signal.throwIfAborted();
    if (!await authorize() || signal.aborted) return { result: "failed" };
    this.messages.push(message);
    // The local browser fixture edits this reply before pressing Send again.
    if (message.questions.some(q => q.answer === "[test refusal]")) return { result: "refused" };
    return { result: "accepted", messageId: "fake-" + message.sendId };
  }
}

export function answerTransport() {
  const config = env();
  if (config.ANSWER_MAIL_TEST_ENABLED === "1") return new FakeAnswerTransport();
  // A local run never reaches Postmark, whatever .env holds; the drill script
  // is the deliberate path for real development mail. The fake spends real
  // question receipts, so only explicit loopback tests opt in (above).
  if (isLoopbackUrl(config.APP_URL)) return null;
  if (!config.ANSWER_POSTMARK_SERVER_TOKEN || !config.ANSWER_EMAIL_FROM) return null;
  return new PostmarkTransport(config.ANSWER_POSTMARK_SERVER_TOKEN, config.ANSWER_EMAIL_FROM);
}
