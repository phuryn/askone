const FEED_PREFIX = "/api/room-feed/";

export type RoomFeedSurface = "audience" | "wall";

export function roomFeedPath(code: string, surface: RoomFeedSurface = "audience") {
  return `${FEED_PREFIX}${code.toUpperCase()}${surface === "wall" ? "/wall" : ""}`;
}

/** Noncanonical URLs redirect at the handler, before any database read. */
export function roomFeedRedirect(url: URL): Response | undefined {
  // URL.pathname keeps percent escapes. Decode the segment before checking
  // it so an escaped spelling cannot create a second cached room.
  const match = /^\/api\/room-feed\/((?:[a-z0-9]|%[0-9a-f]{2}){6})(\/wall)?\/?$/i.exec(url.pathname);
  if (!match) return;
  const [, segment, wall] = match;
  const code = segment.replace(/%([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  if (!/^[a-z0-9]{6}$/i.test(code)) return;
  const canonical = roomFeedPath(code, wall ? "wall" : "audience");
  if (url.pathname !== canonical || url.search) {
    return new Response(null, { status: 308, headers: { Location: canonical, "Cache-Control": "no-store" } });
  }
}
