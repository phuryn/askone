import { memberRoomSettings, resolveRoom } from "@/lib/rooms";
import { currentCaller } from "@/lib/session";
import { requestOrigin } from "@/lib/request";
import { sessionCalendar } from "@/lib/session-calendar";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const caller = await currentCaller();
  const resolved = caller && /^[A-Za-z0-9]{6}$/.test(code) ? await resolveRoom(code) : null;
  const settings = resolved ? await memberRoomSettings(resolved, caller) : null;
  const schedule = settings?.schedule;
  if (!resolved || !schedule?.startsAt || !schedule.startsTz) {
    return new Response("Not found", { status: 404 });
  }
  const room = resolved.room;
  return new Response(sessionCalendar({
    code: room.code, name: room.name, url: `${requestOrigin()}/r/${room.code}`,
    startsAt: schedule.startsAt, startsTz: schedule.startsTz, repeat: schedule.repeat,
  }), { headers: {
    "Content-Type": "text/calendar; charset=utf-8",
    "Content-Disposition": `attachment; filename="askone-${room.code}.ics"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}
