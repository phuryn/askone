import { z } from "zod";
import type { Outcome } from "./transport";

// Read 2026-12-18 https://postmarkapp.com/developer/api/overview#error-codes
// HTTP 401 / code 10: token. 412/413: approval. 422: server/account.
// 1235/1236: stream. 1480: IP. Preserve the existing setup warning for
// legacy 400/401/405 responses. The current table doesn't list those ErrorCodes.
// Only 422 with code 406 is an inactive recipient. HTTP 429, 5xx (including
// 100/101), network errors and timeouts are retryable on the next press.
const configuration = new Set([10, 400, 401, 405, 412, 413, 422, 1235, 1236, 1480]);
const reply = z.object({ ErrorCode: z.number(), MessageID: z.unknown().optional() });

export type MailContent = {
  Subject: string; TextBody: string; HtmlBody: string;
  Headers?: { Name: string; Value: string }[];
};

// One wire adapter for the application and the operator's synthetic drill.
export async function postmarkRequest(
  token: string, from: string, to: string, sendId: string, content: MailContent,
  signal: AbortSignal, request = fetch,
): Promise<Outcome> {
  // Postmark accepts comma-separated destinations. Require one bare address.
  if (!z.email().safeParse(to).success) return { result: "refused" };

  // Read 2026-12-18 https://postmarkapp.com/developer/api/email-api
  // https://postmarkapp.com/developer/api/messages-api (metadata_send_id).
  try {
    const response = await request("https://api.postmarkapp.com/email", {
      method: "POST", cache: "no-store", redirect: "error", signal,
      headers: { Accept: "application/json", "Content-Type": "application/json", "X-Postmark-Server-Token": token },
      body: JSON.stringify({
        From: `AskOne <${from}>`, To: to, ...content, MessageStream: "outbound",
        TrackOpens: false, TrackLinks: "None", Metadata: { send_id: sendId },
      }),
    });
    if (response.status === 401) return { result: "configuration" };
    if (response.status === 429 || response.status >= 500) return { result: "failed" };
    const { ErrorCode, MessageID } = reply.parse(await response.json());
    if (response.status === 200 && ErrorCode === 0 && typeof MessageID === "string" && /^[\w-]{1,128}$/.test(MessageID)) {
      return { result: "accepted", messageId: MessageID };
    }
    if (response.status === 422 && ErrorCode === 406) return { result: "inactive" };
    if (configuration.has(ErrorCode)) return { result: "configuration" };
    return { result: response.ok ? "failed" : "refused" };
  } catch {
    return { result: "failed" };
  }
}
