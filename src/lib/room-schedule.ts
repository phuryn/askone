/** The member's start label uses the saved room zone. The phone's waiting
 * card instead formats the opening instant in the participant's device zone. */
export function formatRoomStarts(startsAt: string | null, startsTz: string | null): string | null {
  const when = formatRoomStartTime(startsAt, startsTz);
  return when && `Starts ${when}`;
}

/** The same clock without the word, for a cell whose column is already named
 *  Starts (the rooms list), where "Starts Nov 7" would say it twice. */
export function formatRoomStartTime(startsAt: string | null, startsTz: string | null): string | null {
  if (!startsAt || !startsTz) return null;
  const instant = new Date(startsAt);
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone: startsTz, month: "short", day: "numeric",
  }).format(instant);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: startsTz, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(instant);
  return `${date}, ${time} · ${startsTz}`;
}

export const AUTO_OPEN_LABEL = "Open the room by itself at this time";

export function automaticOpeningNote(verb: "opens" | "reopens") {
  return `The room ${verb} on the first visit at or after the start time.`;
}

export const SCHEDULE_VISITS = "Opening the room link, the public or presenter wall, the console or your organization’s Rooms page counts as a visit.";
export const ACTIVE_ROOM_DEFINITION = "A room is active when it’s open or set to open by itself.";
export function activeRoomAllowance(limit: number) {
  return `Your plan allows ${limit} active rooms at a time.`;
}
export const FREE_ROOM_SLOT = `To free a slot, make one of your active rooms inactive: close it if it’s open, and if it’s set to open by itself, turn off “${AUTO_OPEN_LABEL}” under Next session or remove its schedule. A live room set to open by itself needs both.`;
export const CARRY_OVER_HELP = {
  on: "With carry-over on, approved and waiting questions move to the next session. They keep their votes, comments, pins and original times.",
  stays: "Answered and hidden questions stay in the previous session.",
  off: "With carry-over off, the next session starts with an empty list.",
  earlier: "appears only if a past session has questions you can see.",
};
export const UPCOMING_HINT = "Adding a start time makes Save as upcoming the default. The room opens by itself at that time. You can change this under Next session on the room’s page.";

export const SESSION_REPEATS = {
  none: "Doesn't repeat",
  week: "Every week",
  "2weeks": "Every 2 weeks",
} as const;
export type SessionRepeat = keyof typeof SESSION_REPEATS;
export type SessionSchedule = {
  startsAt: string | null;
  startsTz: string | null;
  repeat: SessionRepeat;
  autoOpen: boolean;
  carryOver: boolean;
};

/** A dated repeat keeps the room even if the host opens it by hand. */
export function isRepeatingSession(startsAt: string | null | undefined, repeat: string | undefined) {
  return !!startsAt && (repeat === "week" || repeat === "2weeks");
}

function sessionDate(instant: string, timeZone: string | undefined, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone }).format(new Date(instant));
}

function sessionClock(at: string, zone?: string) {
  return sessionDate(at, zone, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

export function sessionDisplayDay(at: string, zone?: string) {
  return sessionDate(at, zone, { weekday: "short", month: "short", day: "numeric" });
}

export function timeZoneForRoom(room: { starts_tz?: string | null; session_time_zone?: string | null; prepare_creation_start?: unknown }) {
  const original = Array.isArray(room.prepare_creation_start) ? room.prepare_creation_start[1] : null;
  for (const zone of [room.starts_tz, room.session_time_zone, original]) {
    if (typeof zone !== "string" || !zone) continue;
    try { return new Intl.DateTimeFormat("en-US", { timeZone: zone }).resolvedOptions().timeZone; }
    catch { /* Older Prepare accepted a zone label without validating it. */ }
  }
  return "UTC";
}

/** Fixed-width local date and time for spreadsheet sorting. */
export function sessionCsvTime(at: string | null | undefined, timeZone: string): string | null {
  if (!at) return null;
  const format = new Intl.DateTimeFormat("sv-SE", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  const parts = Object.fromEntries(format.formatToParts(new Date(at)).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

export function sessionDisplayTime(at: string, zone?: string) {
  return `${sessionDisplayDay(at, zone)} at ${sessionClock(at, zone)}`;
}

export function nextSessionHint({ startsAt, startsTz, repeat, autoOpen }: SessionSchedule) {
  if (!startsAt || !startsTz) return "Not scheduled";
  const day = sessionDisplayDay(startsAt, startsTz);
  return [`${day}, ${sessionClock(startsAt, startsTz)}`,
    ...(repeat === "none" ? [] : [SESSION_REPEATS[repeat].toLowerCase()]),
    autoOpen ? "opens by itself" : "opens manually",
  ].join(" · ");
}

export function sessionInvite(name: string, code: string, url: string,
  at: string, zone: string, repeat: SessionRepeat): string {
  const time = `${sessionClock(at, zone)} (${zone})`;
  const day = sessionDate(at, zone, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const weekday = sessionDate(at, zone, { weekday: "long" });
  const when = repeat === "none" ? `${day} at ${time}`
    : `every ${repeat === "2weeks" ? "second " : ""}${weekday} at ${time}, next on ${day}`;
  const link = url.replace(/^https?:\/\//, "");
  const home = new URL(url).host;
  return `${name}: ${when}. Ask and vote from your phone at ${link}, or go to ${home}/join and enter ${code}. No account needed.`;
}
