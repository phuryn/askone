import { hasPermission } from "@/lib/authz";
import { currentCaller } from "@/lib/session";
import { resolveRoom } from "@/lib/rooms";
import { db } from "@/lib/db";
import { surveyResultsForRoom } from "@/lib/member-surveys";
import { rateLimit } from "@/lib/rate-limit";
import { SURVEYS_CSV_HEADER, surveyCsvRow } from "@/lib/export";
import { roomExportFile } from "@/lib/export-name";
import { sessionCsvTime, timeZoneForRoom } from "@/lib/room-schedule";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9]{6}$/.test(code)) return new Response("Not found", { status: 404 });
  const resolved = await resolveRoom(code);
  const caller = await currentCaller();
  if (!resolved || !hasPermission(resolved.workspace, caller, "room:manage")) return new Response("Not found", { status: 404 });
  const limited = await rateLimit(resolved.workspace.id, caller!.userId, "export", 10);
  if (limited) return new Response(limited.error, { status: 429, headers: { "Retry-After": String(limited.retryAfter) } });

  const pageSize = 250;
  const roomId = resolved.room.id;
  async function page(after?: { position: number; id: string }) {
    let query = db().from("surveys")
      .select("id,position,question,status,mode,results_public,kind,correct_option_id,rating_min_label,rating_max_label,session:room_sessions!surveys_session_fkey(started_at)")
      .eq("room_id", roomId).order("position").order("id");
    if (after) query = query.or(`position.gt.${after.position},and(position.eq.${after.position},id.gt.${after.id})`);
    const { data, error } = await query.limit(pageSize);
    if (error) throw error;
    return data;
  }
  let surveys = await page();
  const encoder = new TextEncoder();
  const zone = timeZoneForRoom(resolved.room);
  let index = 0;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode("\uFEFF" + SURVEYS_CSV_HEADER));
    },
    async pull(controller) {
      try {
        while (true) {
          if (index === surveys.length) {
            if (index < pageSize) { controller.close(); return; }
            surveys = await page(surveys[index - 1]);
            index = 0;
            continue;
          }
          const survey = surveys[index++];
          const results = await surveyResultsForRoom(resolved, caller!, survey.id);
          // A pull that emits nothing can leave the pending read waiting forever.
          if (results.kind === "word_cloud" && !results.words.length) continue;
          const session = sessionCsvTime(survey.session?.started_at, zone);
          if (results.kind === "word_cloud") for (const word of results.words) controller.enqueue(encoder.encode(surveyCsvRow({
            position: survey.position, question: survey.question, status: survey.status, mode: null,
            resultsPublic: survey.results_public, option: "", count: word.count, respondents: results.respondents,
            kind: "word_cloud", score: null, correct: null, average: null, response: word.word,
          }, session)));
          for (const option of results.options) controller.enqueue(encoder.encode(surveyCsvRow({
            position: survey.position, question: survey.question, status: survey.status,
            mode: survey.mode, resultsPublic: survey.results_public, option: option.label,
            count: option.count, respondents: results.respondents,
            kind: survey.kind, score: results.kind === "rating" && "score" in option ? option.score : null,
            correct: survey.correct_option_id ? option.id === survey.correct_option_id : null,
            average: results.kind === "rating" ? results.average : null,
            lowLabel: survey.rating_min_label, highLabel: survey.rating_max_label,
          }, session)));
          return;
        }
      } catch { controller.error(new Error("Export could not be completed. Please retry.")); }
    },
  });
  return new Response(body, { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": roomExportFile(resolved.room, "surveys").contentDisposition,
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
  } });
}
