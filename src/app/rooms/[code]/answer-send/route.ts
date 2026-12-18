import { maySendAnswers } from "@/lib/answer-mail/access";
import { answerPreview, sendReadyAnswers } from "@/lib/answer-mail/send";
import { answerTransport } from "@/lib/answer-mail/transport";
import { demoRoomCode } from "@/lib/demo-config";
import { rateLimit } from "@/lib/rate-limit";
import { assertSameOrigin, CrossOrigin } from "@/lib/request";
import { resolveRoom } from "@/lib/rooms";
import { currentCaller } from "@/lib/session";
import { roomCode } from "@/lib/validation";

type Context = { params: Promise<{ code: string }> };
const headers = { "Cache-Control": "private, no-store" };
const refuse = (status: number) => new Response(null, { status, headers });

async function handle({ params }: Context, send: boolean) {
  const started = Date.now();
  try {
    if (send) await assertSameOrigin();
    const code = roomCode.safeParse((await params).code);
    if (!code.success || code.data === demoRoomCode()) return refuse(404);
    const transport = answerTransport();
    if (!transport) return refuse(404);
    const caller = await currentCaller();
    if (!caller) return refuse(404);
    const resolved = await resolveRoom(code.data);
    if (!resolved || !await maySendAnswers(resolved.workspace, caller)) return refuse(404);
    const { workspace, room } = resolved;
    const limited = await rateLimit(workspace.id, caller.userId, "room", 30);
    if (limited) return new Response(null, { status: 429, headers: { ...headers, "Retry-After": String(limited.retryAfter) } });
    const result = send ? await sendReadyAnswers(workspace.id, room.id, transport, started) : await answerPreview(workspace.id, room.id);
    return result ? Response.json(result, { headers }) : refuse(404);
  } catch (error) {
    return refuse(error instanceof CrossOrigin ? 403 : 503);
  }
}

export function GET(_request: Request, context: Context) {
  return handle(context, false);
}

// The URL is the entire command. Never deserialize browser-supplied mail data.
export function POST(_request: Request, context: Context) {
  return handle(context, true);
}
