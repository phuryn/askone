import "server-only";
import { z } from "zod";
import { db } from "./db";
import { id as uuid } from "./validation";

export const timerCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), minutes: z.number().int().min(3).max(10) }),
  z.object({ action: z.enum(["addMinute", "stop", "keepGoing", "moveOn", "markAnswered"]), roundId: uuid }),
]);
export const moderationReceipt = z.object({ token: uuid, transaction: z.string().regex(/^\d+$/) });

// Both entry points check question:moderate and spend the moderation budget
// before calling these. SQL checks the question under the room lock.
type Target = { workspace: { id: string }; room: { id: string } };

export function writeTimer(resolved: Target, request: {
  questionId: string; sessionId: string; command: z.infer<typeof timerCommand>;
}) {
  const { command } = request;
  return db().rpc("change_question_timer", {
    p_workspace_id: resolved.workspace.id, p_room_id: resolved.room.id,
    p_session_id: uuid.parse(request.sessionId), p_question_id: uuid.parse(request.questionId),
    p_action: command.action, ...(command.action === "start" ? { p_minutes: command.minutes } : { p_round_id: command.roundId }),
  });
}

export function undoModeration(resolved: Target, questionId: string, token: string) {
  return db().rpc("undo_console_question", {
    p_room_id: resolved.room.id, p_workspace_id: resolved.workspace.id, p_question_id: uuid.parse(questionId),
    p_token: uuid.parse(token),
  });
}
