import { z } from "zod";
import { activeRoomAllowance, FREE_ROOM_SLOT, formatRoomStartTime, timeZoneForRoom } from "./room-schedule";

const holders = z.array(z.object({
  name: z.string(), code: z.string().regex(/^[A-Za-z0-9]{6}$/), is_open: z.boolean(),
  opens_at: z.iso.datetime({ offset: true }).nullable(), zone: z.string().nullable(),
}));

export type ActiveRoom = { code: string; name: string; state: string; reservation?: string };

// Only Open now and create-open issue these choices. Treat every field as untrusted
// on return. SQL rechecks ownership, the occurrence and the current active count.
const reservation = z.object({
  organization: z.string().min(1), code: z.string().regex(/^[A-Za-z0-9]{6}$/),
  start: z.iso.datetime({ offset: true }), zone: z.string().min(1).max(64),
});
export function readReservation(form: FormData) {
  const values = form.getAll("reservation");
  if (!values.length) return null;
  if (values.length !== 1 || typeof values[0] !== "string") return false;
  try { return reservation.parse(JSON.parse(values[0])); }
  catch { return false; }
}

/** SQL includes only the holding rooms in this workspace, at the time of refusal.
 * An older writer or a proxy may omit the detail. Never echo a raw DB error. */
export function roomLimitRefusal(limit: number, details?: string | null, openFor?: string) {
  let activeRooms: ActiveRoom[] = [];
  if (details) {
    try {
      const rooms = holders.parse(JSON.parse(details));
      activeRooms = rooms.map(room => {
        const when = formatRoomStartTime(room.opens_at, timeZoneForRoom({ starts_tz: room.zone }));
        const scheduled = when ? `opens by itself on ${when}` : "";
        return { code: room.code, name: room.name,
          state: [room.is_open && "open", scheduled].filter(Boolean).join(" · "),
          ...(openFor && rooms.length === limit && !room.is_open && room.opens_at && room.zone && {
            reservation: JSON.stringify({ organization: openFor, code: room.code, start: room.opens_at, zone: room.zone }),
          }),
        };
      });
    } catch { /* The plan and the next step are still known. */ }
  }
  const excess = activeRooms.length > limit ? ` You have ${activeRooms.length}. ${activeRooms.length - limit + 1} of them must stop being active before you can add another.` : "";
  return { error: `${activeRoomAllowance(limit)}${excess} ${FREE_ROOM_SLOT}`, activeRooms };
}
