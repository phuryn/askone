import { z } from "zod";
import { ApiError } from "@/lib/api-contract";
import { boundedJson } from "@/lib/api-transport";
import { changePresenterQuestion, resolvePresenter } from "@/lib/presenter";
import { PRESENTER_ACTIONS, type PresenterAction } from "@/lib/presenter-controls";
import { OrganizationChanged, requireBoundOrganization } from "@/lib/organization-binding";
import { demoRoomCode } from "@/lib/demo-config";
import { moderationReceipt, timerCommand, undoModeration, writeTimer } from "@/lib/timer-writes";
import { rateLimit } from "@/lib/rate-limit";
import { assertSameOrigin, CrossOrigin } from "@/lib/request";
import { presenterSnapshot } from "@/lib/rooms";
import { id } from "@/lib/validation";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ code: string }> };
const action = z.enum(Object.keys(PRESENTER_ACTIONS) as PresenterAction[]);
const heldIds = z.array(id).max(8);
const change = z.object({ action, questionId: id, held: heldIds.optional() }).strict();
const timed = z.object({ organization: z.string().min(1), sessionId: id, questionId: id, held: heldIds.optional() }).strict();
const input = z.union([change, change.extend({ wasPinned: z.boolean() }),
  timed.extend({ command: timerCommand }), timed.extend({ token: id })]);
const headers = { "Cache-Control": "private, no-store" };

function refuse(status: number, retryAfter?: number) {
  return new Response(null, {
    status, headers: retryAfter ? { ...headers, "Retry-After": String(retryAfter) } : headers,
  });
}

export async function GET(request: Request, { params }: RouteContext) {
  try {
    const presenter = await resolvePresenter((await params).code);
    if (!presenter) return refuse(404);
    const held = heldIds.safeParse(new URL(request.url).searchParams.getAll("held"));
    if (!held.success) return refuse(400);
    const limited = await rateLimit(presenter.workspace.id, presenter.caller.userId, "presenter-poll", 30);
    if (limited) return refuse(429, limited.retryAfter);
    const view = await presenterSnapshot(presenter, held.data);
    return view ? Response.json({ view }, { headers }) : refuse(404);
  } catch {
    return refuse(503);
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  try {
    await assertSameOrigin();
    const presenter = await resolvePresenter((await params).code);
    if (!presenter) return refuse(404);
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return refuse(415);
    const parsed = input.safeParse(await boundedJson(request));
    if (!parsed.success) return refuse(400);
    if ("organization" in parsed.data) {
      if (presenter.room.code === demoRoomCode()) return refuse(404);
      requireBoundOrganization(presenter.workspace, parsed.data);
      if (parsed.data.sessionId !== presenter.room.current_session_id) return refuse(409);
    }
    const limited = await rateLimit(presenter.workspace.id, presenter.caller.userId, "moderate", 120);
    if (limited) return refuse(429, limited.retryAfter);
    const { held, ...mutation } = parsed.data;
    let undo;
    if ("action" in mutation) {
      const result = await changePresenterQuestion(presenter, mutation);
      if (result.status !== 200) return refuse(result.status);
      if ("undo" in result) undo = result.undo;
    } else {
      const { data, error } = "command" in mutation
        ? await writeTimer(presenter, mutation)
        : await undoModeration(presenter, mutation.questionId, mutation.token);
      if (error?.code === "PT404") return refuse(404);
      if (error?.code === "PT409" || error?.code === "PT400") return refuse(409);
      if (error) throw error;
      if ("token" in mutation) {
        if (!data) return refuse(409);
      } else if (mutation.command.action === "moveOn" || mutation.command.action === "markAnswered") {
        const { organization, sessionId, questionId } = mutation;
        undo = { organization, sessionId, questionId, token: moderationReceipt.parse(data).token };
      }
    }
    const view = await presenterSnapshot(presenter, held);
    if (!view) return refuse(404);
    return Response.json({ view, undo }, { headers });
  } catch (error) {
    if (error instanceof OrganizationChanged) return refuse(409);
    if (error instanceof CrossOrigin) return refuse(403);
    if (error instanceof SyntaxError) return refuse(400);
    if (error instanceof ApiError && error.status === 413) return refuse(413);
    return refuse(503);
  }
}
