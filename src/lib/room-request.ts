// A date-derived default changes the creation payload if an uncertain retry
// crosses midnight. A blank name must mean the same thing for every retry.
export const DEFAULT_ROOM_NAME = "Q&A";

/** The retry identity for creating a room.
 *
 *  A creation request id must change exactly when the payload the *server*
 *  receives changes — no more and no less. Too little, and an edited attempt
 *  replays the first room instead of making the one that was asked for. Too
 *  much, and an uncertain attempt the person then touches mints a second room,
 *  which is the duplicate the request id exists to prevent.
 *
 *  Names are trimmed and blank names use DEFAULT_ROOM_NAME, matching the
 *  server's validation and fallback. Editing only that spelling must replay
 *  the first room after an uncertain response.
 *
 *  Starts is where the two intents differ, and it is the case that made this a
 *  function rather than an inline literal. The form carries one Starts field,
 *  but `open_room` is never told about it — "Starts applies to Prepare" — so
 *  two Open now attempts that differ only in Starts are the *same* creation as
 *  far as the database is concerned, and the second must replay the first. Only
 *  `prepare_room` is sent a start instant and zone, so only Prepare counts them
 *  as identity.
 *
 *  Starts keeps its raw spelling here: two spellings that canonicalize to the
 *  same instant could still mint another prepared room. The current form's
 *  datetime-local input emits one canonical spelling for a given moment, and
 *  Intl.DateTimeFormat().resolvedOptions().timeZone is already canonical, so
 *  both raw spellings cannot come from this form. Revisit this exclusion if
 *  either field gains another input source.
 *
 *  Intent leads the key so Prepare and Open now can never replay into each
 *  other, whatever else matches (`prompts/011…`, A3 and A11). The bound
 *  organization travels in the key too so one draft's retry UUID can never be
 *  reused for another organization.
 */
export type RoomIntent = "open" | "prepare";

export function roomRequestKey(
  intent: RoomIntent,
  fields: { organization?: string; name: string; moderation?: "none" | "manual" | "ai"; moderated?: boolean; answersByEmail?: boolean;
    voteLimit?: string; questionMinutes?: string; startsAt: string; startsTz: string },
): string {
  const organization = fields.organization ?? "";
  const name = fields.name.trim() || DEFAULT_ROOM_NAME;
  const moderation = fields.moderation ?? (fields.moderated === false ? "none" : "manual");
  // No offer leaves the workspace preference alone. Explicit off changes it.
  const key = [intent, organization, name, moderation, fields.answersByEmail, fields.voteLimit ?? "", fields.questionMinutes ?? ""];
  if (intent === "prepare") key.push(fields.startsAt, fields.startsTz);
  return JSON.stringify(key);
}
