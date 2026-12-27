import { tzlib_get_ical_block } from "timezones-ical-library";
import { instantToWallTime, wallTimeToInstant } from "./time";
import type { SessionRepeat } from "./room-schedule";

const CRLF = "\r\n";

function calendarText(value: string) {
  return value.replaceAll("\\", "\\\\").replace(/[\r\n]+/g, "\\n").replace(/[,;]/g, "\\$&");
}

function calendarDate(iso: string) {
  return iso.slice(0, 19).replace(/[-:]/g, "").padEnd(15, "0");
}

/** RFC 5545 folds at 75 octets, with the continued line's space included. */
function foldCalendarLine(line: string) {
  let bytes = 0;
  let folded = "";
  for (const character of line) {
    const size = Buffer.byteLength(character);
    if (bytes + size > 75) {
      folded += CRLF + " ";
      bytes = 1;
    }
    folded += character;
    bytes += size;
  }
  return folded;
}

export function sessionCalendar({ code, name, url, startsAt, startsTz, repeat }: {
  code: string; name: string; url: string; startsAt: string; startsTz: string; repeat: SessionRepeat;
}, now = new Date()) {
  const starts = new Date(startsAt);
  const wall = instantToWallTime(starts, startsTz);
  const utc = calendarDate(starts.toISOString()) + "Z";
  const zone = tzlib_get_ical_block(startsTz);
  const [component, tzid] = Array.isArray(zone) ? zone : [];
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//AskOne//Next session//EN", "CALSCALE:GREGORIAN",
    ...(component ? component.trimEnd().split(/\r?\n/) : []),
    "BEGIN:VEVENT", `UID:room-${code}@${new URL(url).hostname}`,
    `DTSTAMP:${calendarDate(now.toISOString())}Z`,
    repeat !== "none" && tzid ? `DTSTART;${tzid}:${calendarDate(wall)}` : `DTSTART:${utc}`,
    `SUMMARY:${calendarText(name)}`, `URL:${url}`, `LOCATION:${calendarText(url)}`,
  ];
  if (repeat !== "none") {
    lines.push(`RRULE:FREQ=WEEKLY;INTERVAL=${repeat === "week" ? 1 : 2}`);
    // The local DTSTART denotes the earlier instant in an autumn fold.
    // An older room can hold the later instant, so override that instance.
    if (tzid && wallTimeToInstant(wall, startsTz).getTime() !== starts.getTime()) {
      lines.push(`EXDATE;${tzid}:${calendarDate(wall)}`, `RDATE:${utc}`);
    }
  }
  lines.push("END:VEVENT", "END:VCALENDAR", "");
  return lines.map(foldCalendarLine).join(CRLF);
}
