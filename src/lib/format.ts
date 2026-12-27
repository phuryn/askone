/* The machine's numbers, as the screens read them. Pure, and `now` is always a
   parameter so the unit suite can hold them. */

/** Elapsed whole minutes, then hours and minutes. An opening under a minute
 * stays honest rather than rounding a few seconds up to a minute. */
export function elapsedLabel(from: string | Date, now: Date): string {
  const start = from instanceof Date ? from : new Date(from);
  const minutes = Math.max(0, Math.floor((now.getTime() - start.getTime()) / 60_000));
  if (minutes === 0) return "<1 min";
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export function pluralLabel(count: number, singular: string, plural = `${singular}s`): string {
  return count === 1 ? singular : plural;
}

/** The day a room closed: `Aug 21`. */
export function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** When a closed organization room is deleted, from its `purge_after`
 *  (the stored deadline, including any extension), or null without one.
 *  Rendered while the room still exists, so a passed date reads as due: the
 *  purge takes it on its next run, not at the instant. */
export function purgeLabel(purgeAfter: string | null, now: Date): string | null {
  if (!purgeAfter) return null;
  const remaining = new Date(purgeAfter).getTime() - now.getTime();
  if (remaining <= 0) return "due for deletion";
  // Only count whole units a host still has to export the room.
  const hours = Math.floor(remaining / 3_600_000);
  if (hours === 0) return "due for deletion in under an hour";
  if (hours < 24) return `deleted in ${hours} ${pluralLabel(hours, "hour")}`;
  const days = Math.floor(hours / 24);
  return `deleted in ${days} ${pluralLabel(days, "day")}`;
}
