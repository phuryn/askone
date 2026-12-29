import "server-only";
import { postmarkRequest, type MailContent } from "./postmark-request";
export type { MailContent } from "./postmark-request";
import { verifiedEmail } from "../organization-service";
import { answerDigest } from "./digest";
import type { AnswerMessage, AnswerTransport, Outcome } from "./transport";

import { CLERK_TEST_ADDRESS } from "../mail-address";

export class PostmarkTransport implements AnswerTransport {
  constructor(private readonly token: string, private readonly from: string, private readonly request = fetch) {}

  send(message: AnswerMessage, signal: AbortSignal, authorize: () => Promise<boolean>) {
    return this.deliver(message.accountId, message.sendId, answerDigest(message), signal, authorize);
  }

  async deliver(accountId: string, sendId: string, content: MailContent, signal: AbortSignal, authorize?: () => Promise<boolean>): Promise<Outcome> {
    if (signal.aborted) return { result: "failed" };
    let to: string | null;
    try {
      to = await verifiedEmail(accountId);
    } catch (error) {
      return { result: error && typeof error === "object" && "status" in error && error.status === 404
        ? "missing" : "failed" };
    }
    // Clerk's SDK may complete after the dispatcher has released this lease.
    if (signal.aborted) return { result: "failed" };
    if (to === null || CLERK_TEST_ADDRESS.test(to)) return { result: "missing" };
    if ((authorize && !await authorize()) || signal.aborted) return { result: "failed" };
    return postmarkRequest(this.token, this.from, to, sendId, content, signal, this.request);
  }
}
