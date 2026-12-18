import "server-only";
import { NotAllowed, requireWorkspaceAccess } from "./authz";
import { db } from "./db";
import { PRESENTER_PIN_TRANSITIONS, PRESENTER_TRANSITIONS, type PresenterChange, type PresenterUndo } from "./presenter-controls";
import { resolveRoom } from "./rooms";
import { currentCaller } from "./session";
import { roomCode } from "./validation";

export async function resolvePresenter(code: string) {
  const parsed = roomCode.safeParse(code);
  if (!parsed.success) return null;
  const caller = await currentCaller();
  if (!caller) return null;
  const resolved = await resolveRoom(parsed.data);
  if (!resolved) return null;
  try {
    requireWorkspaceAccess(resolved.workspace, caller, "question:moderate");
  } catch (error) {
    if (error instanceof NotAllowed) return null;
    throw error;
  }
  return { ...resolved, caller };
}

type Presenter = NonNullable<Awaited<ReturnType<typeof resolvePresenter>>>;

export async function changePresenterQuestion(presenter: Presenter, change: PresenterChange | PresenterUndo) {
  const { action, questionId } = change;
  const roomId = presenter.room.id;
  const args = { p_room_id: roomId, p_question_id: questionId };

  if (action === "pin" || action === "unpin") {
    const pinned = PRESENTER_PIN_TRANSITIONS[action].pinned;
    const undoing = "wasPinned" in change;
    if (undoing && change.wasPinned === pinned) return { status: 409 } as const;
    const { data: current, error: readError } = await db().from("questions")
      .select("pinned").eq("room_id", roomId).eq("id", questionId).eq("status", "approved").maybeSingle();
    if (readError) throw readError;
    const next = undoing ? change.wasPinned : pinned;
    if (!current || current.pinned === next) return { status: 409 } as const;
    const { error } = await db().rpc("set_question_pinned", { ...args, p_pinned: next });
    if (error?.code === "P0002") return { status: 409 } as const;
    if (error) throw error;
    return undoing
      ? { status: 200 } as const
      : { status: 200, undo: { action, questionId, wasPinned: current.pinned } } as const;
  }

  const { from, to } = PRESENTER_TRANSITIONS[action];
  if ("wasPinned" in change) {
    const { data, error } = await db().rpc("undo_presenter_question", {
      ...args, p_workspace_id: presenter.workspace.id,
      p_action: action, p_was_pinned: change.wasPinned,
    });
    if (error?.code === "PT404") return { status: 404 } as const;
    if (error) throw error;
    return data ? { status: 200 } as const : { status: 409 } as const;
  }

  const { data: question, error: readError } = await db().from("questions")
    .select("status,pinned").eq("room_id", roomId).eq("id", questionId).maybeSingle();
  if (readError) throw readError;
  if (!question) return { status: 404 } as const;
  if (question.status !== from) return { status: 409 } as const;
  const { error } = await db().rpc("change_presenter_status", {
    ...args, p_from: [from], p_to: to,
  });
  if (error?.message.includes("question_not_moderatable")) return { status: 409 } as const;
  if (error) throw error;
  return { status: 200, undo: { action, questionId, wasPinned: question.pinned } } as const;
}
