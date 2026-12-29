import "server-only";
import { createHmac } from "node:crypto";
import { db } from "./db";
import { env } from "./env";
import { CLERK_TEST_ADDRESS } from "./mail-address";
import { verifiedEmail } from "./organization-service";
import { emailConfigured, sendMail, type Mail } from "./mail";
import { rateLimit } from "./rate-limit";
import { qaCsv, type ExportQuestion } from "./export";
import { roomExportFile } from "./export-name";
import { CLOSE_COPY } from "./room-copy";
import type { Database } from "./database.types";
export type CloseReceipt = Database["public"]["Tables"]["close_emails"]["Row"];
export function recipientHash(userId: string): string {
  return createHmac("sha256", env().PARTICIPANT_COOKIE_SECRET).update(`close-email:${userId}`).digest("hex");
}
export async function deliverCloseEmail(receipt: CloseReceipt, userId: string, workspaceId: string, code: string): Promise<string | null> {
  // Delivery can fail independently; nothing after a committed close may make
  // the action claim that closure failed or prevent its page revalidation.
  try {
    if (!emailConfigured()) return null;
    if (receipt.recipient_hash !== recipientHash(userId)) return CLOSE_COPY.onlyCloser;
    if (receipt.status === "sent") return CLOSE_COPY.sent;
    const limited = await rateLimit(workspaceId, userId, "email", 5);
    if (limited) return CLOSE_COPY.limited(limited.retryAfter);
    if (receipt.lease_until && Date.parse(receipt.lease_until) > Date.now()) return CLOSE_COPY.sending;
    if (receipt.first_attempt_at && Date.now() - Date.parse(receipt.first_attempt_at) >= 23 * 3600_000) {
      return CLOSE_COPY.expired;
    }
    const to = await verifiedEmail(userId);
    if (!to || CLERK_TEST_ADDRESS.test(to)) return CLOSE_COPY.verify;
    const mail: Mail = {
      to, key: `close-room/${receipt.id}`, subject: `Q&A: ${receipt.room_name}`,
      text: `Your room is closed. The Q&A at close is attached as a CSV file.\n\nOpen your room: ${new URL(`/rooms/${code}`, env().APP_URL)}\n\nShare the current answered Q&A with anyone, no account needed: ${new URL(`/r/${code}?view=answered`, env().APP_URL)}`,
      csv: qaCsv(receipt.questions as unknown as ExportQuestion[]),
      fileName: roomExportFile({ code, name: receipt.room_name }).fileName,
    };
    // HMAC protects even a guessable email address if this database leaks.
    const fingerprint = createHmac("sha256", env().PARTICIPANT_COOKIE_SECRET)
      .update(JSON.stringify({ from: env().EMAIL_FROM, ...mail })).digest("hex");
    const claimed = await db().rpc("claim_close_email", {
      p_email_id: receipt.id, p_recipient_hash: recipientHash(userId), p_payload_hash: fingerprint,
      p_snapshot_revision: receipt.snapshot_revision,
    });
    if (claimed.error?.message === "email_snapshot_changed") {
      return CLOSE_COPY.updated;
    }
    if (claimed.error?.message.includes("email_payload_changed")) {
      return CLOSE_COPY.changed;
    }
    if (claimed.error) throw claimed.error;
    if (!claimed.data?.id) return CLOSE_COPY.cannotRetry;
    try {
      const providerId = await sendMail(mail);
      const sent = { status: "sent", provider_id: providerId, lease_until: null };
      const saved = await db().from("close_emails").update(sent, { count: "exact" })
        .match({ id: receipt.id, snapshot_revision: receipt.snapshot_revision });
      if (saved.error) throw saved.error;
      if (saved.count === 0) {
        // A deletion may have redacted the receipt while delivery was in
        // flight. Record the exact attachment only once delivery is confirmed.
        const recorded = await db().from("close_emails").update({ ...sent, questions: receipt.questions })
          .eq("id", receipt.id).neq("status", "sent");
        if (recorded.error) throw recorded.error;
      }
      return CLOSE_COPY.sent;
    } catch {
      await db().from("close_emails").update({ status: "pending", lease_until: null }).eq("id", receipt.id).neq("status", "sent");
      return CLOSE_COPY.unconfirmed;
    }
  } catch {
    return CLOSE_COPY.failed;
  }
}
