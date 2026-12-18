import { db } from "@/lib/db";
import { stopHash } from "@/lib/answer-mail/stop-token";
import { headers, screen } from "./page-html";

type Context = { params: Promise<{ token: string }> };

// Scanners can visit every link. Never consult the database on a GET.
export async function GET(_request: Request, { params }: Context) {
  return stopHash((await params).token) ? screen("confirm") : screen("invalid", 400);
}

// RFC 8058 §3.1. Bound the stream before parsing even without Content-Length.
async function oneClick(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^(application\/x-www-form-urlencoded|multipart\/form-data)(?:;|$)/i.test(contentType)) return 415;
  const reader = request.body?.getReader();
  if (!reader) return 400;
  const bytes = new Uint8Array(4096);
  let length = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (length + chunk.value.length > bytes.length) {
        await reader.cancel();
        return 413;
      }
      bytes.set(chunk.value, length);
      length += chunk.value.length;
    }
    const form = await new Response(bytes.slice(0, length), { headers: { "Content-Type": contentType } }).formData();
    return [...form].length === 1 && form.get("List-Unsubscribe") === "One-Click" ? 200 : 400;
  } catch {
    return 400;
  }
}

// The token alone authorizes this one action. No cookies, session, Origin
// requirement or redirect. The audience edge rule covers this path.
export async function POST(request: Request, { params }: Context) {
  const hash = stopHash((await params).token);
  if (!hash) return screen("invalid", 400);
  const status = await oneClick(request);
  if (status !== 200) return screen("invalid", status);
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data, error } = await db().rpc("stop_answer_mail", { p_stop_hash: hash });
      if (!error && typeof data === "boolean") return screen(data ? "stopped" : "already");
      if (error?.code !== "40001") break;
    }
  } catch {
    // Never pass a request, token or database exception to path logging.
  }
  return new Response("We couldn’t confirm the change. Please try again.", { status: 503, headers });
}
