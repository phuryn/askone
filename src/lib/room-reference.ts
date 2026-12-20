import "server-only";
import { roomCode } from "./validation";

export type RoomReferenceResult =
  | { ok: true; code: string }
  | { ok: false; reason: "invalid_room"; error: string };

/** A URL contributes just its code; we never contact its host. The resolved
 * room and the authenticated participant determine access. */
export function parseRoomReference(reference: unknown): RoomReferenceResult {
  const bare = roomCode.safeParse(reference);
  if (bare.success) return { ok: true, code: bare.data };
  if (typeof reference === "string") {
    // The join panel and the wall print the link without its scheme
    // (`JoinQr`), so `askone.org/r/K7Q2MX` is what people copy.
    const trimmed = reference.trim();
    const link = /^https?:\/\//i.test(trimmed) ? trimmed
      : /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?\/r\//i.test(trimmed) ? `https://${trimmed}` : null;
    if (link) try {
      const { pathname } = new URL(link);
      const match = /^\/r\/([A-Za-z0-9]{6})(?:\/|$)/.exec(pathname);
      if (match) return { ok: true, code: roomCode.parse(match[1]) };
    } catch {
      // The same actionable refusal covers malformed links and other inputs.
    }
  }
  return { ok: false, reason: "invalid_room", error: "Enter a six-character room code or a room link with /r/<code>." };
}
