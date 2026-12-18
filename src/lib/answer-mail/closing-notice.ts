import "server-only";
import { z } from "zod";
import { db } from "../db";
import { demoRoomCode } from "../demo-config";
import { requestOrigin } from "../request";
import { closingNotice } from "./content";
import { dispatch } from "./send";
import { answerTransport } from "./transport";

const claim = z.object({ id: z.uuid(), people: z.number().int().positive(), ready: z.boolean() });
type Close = {
  workspaceId: string; roomId: string; code: string; name: string;
  closedAt: string; closer: string; hash: string;
};

// Already committed. At most 4s of additional I/O against Netlify's 60s
// synchronous limit, including a stalled Clerk SDK that ignores abort.
export async function sendClosingNotice(close: Close) {
  try {
    if (close.code === demoRoomCode()) return;
    const transport = answerTransport();
    if (!transport) return;
    const { data, error } = await db().rpc("claim_closing_notice", {
      p_workspace_id: close.workspaceId, p_room_id: close.roomId, p_closed_at: close.closedAt,
      p_recipient_hash: close.hash, p_demo_code: demoRoomCode(),
    }).abortSignal(AbortSignal.timeout(1000));
    if (error || !data) return;
    const { id, people, ready } = claim.parse(data);
    const outcome = await dispatch(signal =>
      transport.deliver(close.closer, id, closingNotice(close, people, ready, requestOrigin()), signal), 2000);

    // Missing here is the closer. Never invoke follower completion or cleanup.
    await db().from("answer_sends").update({
      result: outcome.result === "configuration" ? "refused" : outcome.result,
      message_id: outcome.result === "accepted" ? outcome.messageId : null,
    }).match({ id, room_id: close.roomId, kind: "reminder", result: "reserved" })
      .abortSignal(AbortSignal.timeout(1000)).throwOnError();
  } catch {
    // No retry, even if a lost reply left the attempt unconfirmed.
  }
}
