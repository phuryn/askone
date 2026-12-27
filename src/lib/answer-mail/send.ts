import "server-only";
import { z } from "zod";
import { db } from "../db";
import { demoRoomCode } from "../demo-config";
import { requestOrigin } from "../request";
import { env } from "../env";
import { stopHash, stopToken } from "./stop-token";
import type { AnswerTransport, Outcome } from "./transport";

const counts = z.object({ answers: z.number(), people: z.number() });
export type AnswerCounts = z.infer<typeof counts>;
const preview = counts.extend({
  questions: z.array(z.object({ question: z.string(), answer: z.string().regex(/\S/) })),
}).refine(value => value.questions.length === value.answers);
export type AnswerPreview = z.infer<typeof preview>;
const batch = counts.extend({
  room: z.object({ code: z.string(), name: z.string() }),
  answered: z.number(),
  answeredEarlier: z.boolean().optional(),
  messages: z.array(z.object({
    id: z.string(), account: z.string(), group_id: z.uuid(),
    questions: z.array(z.object({
      id: z.string(), question: z.string(), comment: z.string().regex(/\S/), status: z.enum(["approved", "answered", "pending"]),
      earlier: z.boolean().optional(),
    })),
  })),
});

export type SendResult = {
  sent: number; sentAnswers: number; failed: number; failedAnswers: number; skipped: number;
  configurationError?: boolean;
};

async function prepare(workspaceId: string, roomId: string, reserve: boolean) {
  const { data, error } = await db().rpc("prepare_answer_send", {
    p_workspace_id: workspaceId, p_room_id: roomId, p_reserve: reserve, p_demo_code: demoRoomCode(),
  });
  if (error) throw error;
  return data;
}

export async function answerCounts(workspaceId: string, roomId: string) {
  // Explicit projection even if the RPC grows new fields.
  return counts.nullable().parse(await prepare(workspaceId, roomId, false));
}

// Only the explicit admin review reads text. Project both levels before the
// response leaves the server, even if the RPC later gains private fields.
export async function answerPreview(workspaceId: string, roomId: string) {
  const { data, error } = await db().rpc("preview_answer_send", {
    p_workspace_id: workspaceId, p_room_id: roomId, p_demo_code: demoRoomCode(),
  });
  if (error) throw error;
  return preview.nullable().parse(data);
}

export async function dispatch(deliver: (signal: AbortSignal) => Promise<Outcome>, budget: number): Promise<Outcome> {
  const failed = { result: "failed" } as const;
  if (budget <= 0) return failed;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<Outcome>(resolve => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(failed);
      }, Math.min(budget, 8000));
    });
    return await Promise.race([deliver(controller.signal), timeout]);
  } catch {
    return failed;
  } finally {
    clearTimeout(timer);
  }
}

// Netlify synchronous functions: 60s (credit-based Pro, read 2026-12-18,
// https://docs.netlify.com/build/functions/configuration/). Stop dispatch by
// 45s from route entry and 20s from reservation start, leaving 15s on the
// request and 10s on the SQL lease. Each worker records replies immediately.
export async function sendReadyAnswers(workspaceId: string, roomId: string, transport: AnswerTransport, started = Date.now()): Promise<SendResult> {
  const deadline = Math.min(started + 45_000, Date.now() + 20_000);
  if (deadline <= Date.now()) throw new Error("Answer send deadline reached");
  const prepared = batch.nullable().parse(await prepare(workspaceId, roomId, true));
  const result: SendResult = { sent: 0, sentAnswers: 0, failed: 0, failedAnswers: 0, skipped: 0 };
  if (!prepared) return result;
  const { room, answered, answeredEarlier, messages } = prepared;
  const origin = requestOrigin();
  const liveUrl = origin + "/r/" + room.code;
  const answeredUrl = liveUrl + "?view=answered";
  const earlierUrl = liveUrl + "?view=earlier";
  let unconfirmed = false;
  const queue = messages.values();
  async function worker() {
    for (const { id, account, group_id, questions } of queue) {
      const token = stopToken(group_id, env().PARTICIPANT_COOKIE_SECRET);
      const outcome = await dispatch(signal => transport.send({
        sendId: id, accountId: account, room, stopUrl: origin + "/api/answer-stop/" + token,
        answered: answered ? { count: answered, url: answeredUrl, ...(answeredEarlier && { earlierUrl }) } : null,
        questions: questions.map(q => ({
          id: q.id, question: q.question, answer: q.comment,
          url: q.earlier ? earlierUrl : q.status === "answered" ? answeredUrl : liveUrl,
          ...(q.status === "pending" ? { unpublished: true } : q.earlier ? { earlier: true } : {}),
        })),
      }, signal, async () => {
        const { data, error } = await db().rpc("bind_answer_stop", {
          p_room_id: roomId, p_send_id: id, p_group_id: group_id,
          p_count: questions.length, p_stop_hash: stopHash(token)!,
        });
        return !error && data === true;
      }), result.configurationError ? 0 : deadline - Date.now());
      const accepted = outcome.result === "accepted";
      if (outcome.result === "configuration") result.configurationError = true;
      try {
        const { data, error } = await db().rpc("finish_answer_send", {
          p_room_id: roomId, p_send_id: id, p_result: outcome.result === "configuration" ? "refused" : outcome.result,
          ...(accepted && { p_message_id: outcome.messageId }),
          ...(outcome.result === "missing" && { p_missing_account: account }),
        });
        if (error || !data) unconfirmed = true;
      } catch {
        unconfirmed = true;
      }
      if (accepted) {
        result.sent++;
        result.sentAnswers += questions.length;
      } else if (outcome.result === "inactive" || outcome.result === "missing") {
        result.skipped++;
      } else {
        result.failed++;
        result.failedAnswers += questions.length;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(8, messages.length) }, worker));
  if (unconfirmed) throw new Error("Could not confirm answer send records");
  return result;
}
