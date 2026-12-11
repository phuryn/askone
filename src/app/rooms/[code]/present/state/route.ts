import { z } from "zod";
import { ApiError } from "@/lib/api-contract";
import { boundedJson } from "@/lib/api-transport";
import { changePresenterQuestion, resolvePresenter } from "@/lib/presenter";
import { PRESENTER_TRANSITIONS, type PresenterAction } from "@/lib/presenter-controls";
import { rateLimit } from "@/lib/rate-limit";
import { assertSameOrigin, CrossOrigin } from "@/lib/request";
import { presenterSnapshot } from "@/lib/rooms";
import { id } from "@/lib/validation";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ code: string }> };
const action = z.enum(Object.keys(PRESENTER_TRANSITIONS) as PresenterAction[]);
const change = z.object({ action, questionId: id }).strict();
const input = z.union([change, change.extend({ wasPinned: z.boolean() })]);
const headers = { "Cache-Control": "private, no-store" };

function refuse(status: number, retryAfter?: number) {
  return new Response(null, {
    status, headers: retryAfter ? { ...headers, "Retry-After": String(retryAfter) } : headers,
  });
}

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const presenter = await resolvePresenter((await params).code);
    if (!presenter) return refuse(404);
    const limited = await rateLimit(presenter.workspace.id, presenter.caller.userId, "presenter-poll", 30);
    if (limited) return refuse(429, limited.retryAfter);
    const view = await presenterSnapshot(presenter.room.code);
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
    const limited = await rateLimit(presenter.workspace.id, presenter.caller.userId, "moderate", 120);
    if (limited) return refuse(429, limited.retryAfter);
    const result = await changePresenterQuestion(presenter, parsed.data);
    if (result.status !== 200) return refuse(result.status);
    const view = await presenterSnapshot(presenter.room.code);
    if (!view) return refuse(404);
    return Response.json({ view, undo: "undo" in result ? result.undo : undefined }, { headers });
  } catch (error) {
    if (error instanceof CrossOrigin) return refuse(403);
    if (error instanceof SyntaxError) return refuse(400);
    if (error instanceof ApiError && error.status === 413) return refuse(413);
    return refuse(503);
  }
}
