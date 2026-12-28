import { z } from "zod";
import { askQuestion, setVote, setTimerVote, setDisplayName, answerSurvey, answerWordCloud } from "@/app/actions";
import { assertSameOrigin } from "@/lib/request";
import { displayName, questionBody, surveyAnswer, wordCloudAnswer } from "@/lib/validation";
import { prepareVisitor } from "@/lib/visitor";
import { feedOptions } from "@/lib/feed";
import { audienceRoomView, participantWaitingState } from "@/lib/rooms";

const feed = z.object({ sort: z.enum(["top", "recent"]), view: z.enum(["audience", "answered"]), cursor: z.string().max(500).nullable() });
// Admission validates the optional measurement label. An unrecognized value
// must never make an otherwise valid action fail schema validation.
const choice = { feed: feed.optional(), offer: z.unknown().optional() };
const privateHeaders = { "Cache-Control": "private, no-store", "Netlify-CDN-Cache-Control": "no-store" };
const actionSchema = z.discriminatedUnion("action", [
  // Cookie bootstrap. A Server Action that sets a cookie makes Next re-render
  // the whole page on the server and ship it back (`07-mutating-data.md`), so
  // every audience member's first visit paid a second full render, with its
  // database reads, just after hydration. A route handler sets the same cookie
  // and nothing else happens. It still only issues the cookie: no admission.
  z.object({ action: z.literal("prepare") }),
  z.object({ action: z.literal("ask"), text: z.string().refine(text => questionBody.safeParse(text).success), requestId: z.uuid(), ...choice }),
  z.object({ action: z.literal("vote"), questionId: z.uuid(), voted: z.boolean(), ...choice }),
  z.object({ action: z.literal("timerVote"), questionId: z.uuid(), roundId: z.uuid(), keepGoing: z.boolean(), ...choice }),
  z.object({ action: z.literal("name"), name: z.string().refine(name => displayName.safeParse(name).success), ...choice }),
  surveyAnswer.extend({ action: z.literal("answer"), ...choice }),
  wordCloudAnswer.extend({ action: z.literal("word_cloud"), ...choice }),
]);

/** A waiting check reads moderation state and the visitor's limited votes. The full view also serves
 * recovery after an uncertain write and browser bundles from before this split. */
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9]{6}$/.test(code)) return Response.json({ error: "Room not found." }, { status: 404, headers: privateHeaders });
  const query = new URL(request.url).searchParams;
  const view = query.get("view") === "answered" ? "answered" : "audience";
  const state = query.get("waiting") === "1"
    ? await participantWaitingState(code)
    : await audienceRoomView(code, feedOptions({ sort: query.get("sort") ?? undefined, cursor: query.get("cursor") ?? undefined }, view), view);
  return state
    ? Response.json({ ok: true, state }, { headers: privateHeaders })
    : Response.json({ error: "Room not found." }, { status: 404, headers: privateHeaders });
}

export async function POST(request: Request, { params }: { params: Promise<{ code: string }> }) {
  try { await assertSameOrigin(); } catch { return Response.json({ error: "Origin refused." }, { status: 403 }); }
  const { code } = await params;
  if (!/^[A-Za-z0-9]{6}$/.test(code)) return Response.json({ error: "Room not found." }, { status: 404 });
  // Bound the body even if Content-Length is absent or dishonest.
  let body = "";
  const reader = request.body?.getReader();
  if (!reader) return Response.json({ error: "Invalid action." }, { status: 400 });
  const decoder = new TextDecoder();
  let bytes = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > 4096) { await reader.cancel(); return Response.json({ error: "Request too large." }, { status: 413 }); }
    body += decoder.decode(chunk.value, { stream: true });
  }
  body += decoder.decode();
  let input;
  try { input = actionSchema.safeParse(JSON.parse(body)); } catch { return Response.json({ error: "Invalid action." }, { status: 400 }); }
  if (!input.success) return Response.json({ error: "Invalid action." }, { status: 400 });
  const data = input.data;
  if (data.action === "prepare") {
    await prepareVisitor();
    return Response.json({ ok: true }, { headers: privateHeaders });
  }
  const result = data.action === "ask" ? await askQuestion(code, data.text, data.requestId, data.offer)
    : data.action === "vote" ? await setVote(code, data.questionId, data.voted, data.offer)
    : data.action === "timerVote" ? await setTimerVote(code, data.questionId, data.roundId, data.keepGoing, data.offer)
    : data.action === "answer" ? await answerSurvey(code, data.surveyId, data.optionIds, !data.feed, data.offer)
    : data.action === "word_cloud" ? await answerWordCloud(code, data.surveyId, data.text, !data.feed, data.offer)
    : await setDisplayName(code, data.name, data.offer);
  const retryAfter = "error" in result ? result.retryAfter : undefined;
  if (data.feed && !retryAfter) {
    const state = await audienceRoomView(code, feedOptions({ ...data.feed, cursor: data.feed.cursor ?? undefined }, data.feed.view), data.feed.view);
    // Both successes and refusals carry the caller's own current view, so a
    // ban becomes the banned screen on the POST that refuses the action.
    const nameBlockedUntil = "nameBlockedUntil" in result ? result.nameBlockedUntil : undefined;
    return Response.json("error" in result ? { error: result.error, nameBlockedUntil, state } : { ok: true, state },
      { status: "error" in result ? 400 : 200, headers: privateHeaders });
  }
  // Keep the original receipt for browser bundles already open at deploy.
  const response = (data.action === "answer" || data.action === "word_cloud") && !("error" in result)
    ? { ok: true, survey: "survey" in result ? result.survey : null }
    : result;
  return Response.json(response, { status: retryAfter ? 429 : "error" in result ? 400 : 200,
    headers: { ...privateHeaders, ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}) } });
}
