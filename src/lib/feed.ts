import { z } from "zod";

const cursorSchema = z.object({
  bucket: z.number().int().min(-1).max(2), // Now precedes the waiting bucket.
  pin: z.number().int().min(0).max(1),
  score: z.number().int().min(-2147483647).max(0),
  time: z.string().regex(/^-?\d+(\.\d+)?$/).max(30),
  id: z.uuid(),
  view: z.enum(["moderate", "audience", "answered"]).optional(),
  // How many rows the pages before this one numbered; display only, never read by SQL.
  ranked: z.number().int().min(0).max(1_000_000).optional(),
});
export type FeedOptions = { sort: "top" | "recent"; cursor: string | null };
export type FeedCursor = z.infer<typeof cursorSchema>;
export type MemberFeedView = "moderate" | "audience" | "answered" | "earlier";
export type PublicFeedView = Extract<MemberFeedView, "audience" | "answered">;
export type PhoneFeedView = PublicFeedView | "earlier";

/** Question-view navigation keeps the selected sort; callers explicitly
 * discard a cursor when changing the view it was issued for. */
export function questionFeedHref(base: string, options: FeedOptions, view: MemberFeedView = "moderate"): string {
  const [path, existing] = base.split("?");
  const query = new URLSearchParams(existing);
  query.set("sort", options.sort);
  query.delete("view");
  query.delete("cursor");
  if (view !== "moderate") query.set("view", view);
  if (options.cursor) query.set("cursor", options.cursor);
  return `${path}?${query}`;
}
export function feedOptions(params: Record<string, string | string[] | undefined>, view?: MemberFeedView): FeedOptions {
  const rawCursor = typeof params.cursor === "string" ? params.cursor : null;
  const cursor = parseCursor(rawCursor);
  // 2026-09-16: replaying an audience cursor in Moderate skips waiting rows;
  // SQL filters visibility before paging. Untagged legacy cursors still work.
  // Public and member views now both tag their cursor, so changing between the
  // live and answered sets always returns to that view's first page.
  return {
    sort: params.sort === "recent" ? "recent" : "top",
    cursor: view === "earlier" ? (parseEarlierCursor(rawCursor) ? rawCursor : null)
      : cursor && (view === undefined || cursor.view === undefined || cursor.view === view) ? rawCursor : null,
  };
}

const earlierCursorSchema = z.object({
  sessionStartedAt: z.iso.datetime({ offset: true }), sessionId: z.uuid(),
  createdAt: z.iso.datetime({ offset: true }), id: z.uuid(),
});

export function parseEarlierCursor(value: string | null) {
  if (!value || value.length > 500) return null;
  try {
    const result = earlierCursorSchema.safeParse(JSON.parse(value));
    return result.success ? result.data : null;
  } catch { return null; }
}
/** Only an approved row takes a number in a question list; waiting, answered
 * and AI-rejected rows wear an icon. The server counts with this when it mints
 * the next page's cursor, and the lists number with it, so the two agree. */
export function takesRank(status: string): boolean { return status === "approved"; }
/** The number before a page's first row: what its cursor carries, 0 on the
 * first page. Owner, `2026-12-05`: page 2 restarted at 01 after page 1's 50. */
export function rankBefore(cursor: string | null): number { return parseCursor(cursor)?.ranked ?? 0; }
export function parseCursor(value: string | null) {
  if (!value || value.length > 500) return null;
  try {
    const result = cursorSchema.safeParse(JSON.parse(value));
    return result.success ? result.data : null;
  } catch { return null; }
}

const historyCursorSchema = z.object({ closedAt: z.iso.datetime({ offset: true }), id: z.uuid() });
export function parseHistoryCursor(value: string | null) {
  if (!value || value.length > 200) return null;
  try { const parsed = historyCursorSchema.safeParse(JSON.parse(value)); return parsed.success ? parsed.data : null; }
  catch { return null; }
}
