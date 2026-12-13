import "server-only";
import { createHash } from "node:crypto";
import { ROOM_FEED_READ_AT } from "./room-feed";
import { roomFeedRedirect, type RoomFeedSurface } from "./room-feed-path";
import { sharedRoomFeed } from "./rooms";

const noStore = { "Cache-Control": "no-store", "Netlify-CDN-Cache-Control": "no-store" };

export async function roomFeedResponse(request: Request, code: string, surface: RoomFeedSurface) {
  const redirect = roomFeedRedirect(new URL(request.url));
  if (redirect) return redirect;
  if (!/^[A-Z0-9]{6}$/.test(code)) return new Response(null, { status: 404, headers: noStore });
  try {
    const read = await sharedRoomFeed(code);
    if (!read) return new Response(null, { status: 404, headers: noStore });
    const body = JSON.stringify(read.feed);
    const common = {
      "Content-Type": "application/json",
      "X-Robots-Tag": "noindex, nofollow",
      [ROOM_FEED_READ_AT]: String(read.readAt),
    };
    if (surface === "wall") return new Response(body, { headers: { ...common, ...noStore } });

    const etag = `W/"${createHash("sha256").update(body).digest("base64url")}"`;
    const headers = {
      ...common,
      "Cache-Control": "public, max-age=0, must-revalidate",
      // devpm bypassed durable for TTLs below 10 seconds on 2026-12-13.
      "Netlify-CDN-Cache-Control": "public, s-maxage=10, durable",
      "Netlify-Vary": "query=_rsc|__nextDataReq",
      ETag: etag,
    };
    const tags = request.headers.get("if-none-match")?.split(",").map(tag => tag.trim().replace(/^W\//, ""));
    if (tags?.some(tag => tag === "*" || tag === etag.slice(2))) {
      return new Response(null, { status: 304, headers });
    }
    return new Response(body, { headers });
  } catch (error) {
    console.error("Shared room read failed", error);
    return new Response(null, { status: 503, headers: noStore });
  }
}
