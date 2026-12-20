import { MARKETPLACE_LISTINGS } from "./marketplace";

export const ROOM_OFFER_EXPERIMENT = true;
export type RoomOfferVariant = "today" | "plugins";
/* The version every eligible room shows (owner, `2026-12-19`, ending the
   `2026-12-13` 50/50 draw: "promote our plugins more"). `today` stays
   renderable and countable, so a page loaded under the draw still counts its
   admission, and switching back is this one line. */
export const ROOM_OFFER_SHOWN: RoomOfferVariant = "plugins";
export type RoomOfferPlacement = "footer" | "closed" | "survey";
type RoomOfferDestination = "askone" | "claude" | "chatgpt";
type RoomOfferRedirect = { placement: RoomOfferPlacement; destination: RoomOfferDestination; variant: RoomOfferVariant; href: string };

export function roomOfferEligible({ branded, demo, embed }: { branded: boolean; demo: boolean; embed: boolean }) {
  return ROOM_OFFER_EXPERIMENT && !branded && !demo && !embed;
}

export function roomOfferHref(slot: RoomOfferPlacement, demo = false) {
  return `/?utm_source=${demo ? "demo" : "room"}&utm_medium=participant&utm_campaign=loop&utm_content=${slot}`;
}

export function roomOfferClickHref(place: RoomOfferPlacement, destination: RoomOfferDestination) {
  return `/go/${place}-${destination}`;
}

/* `closed` renders nowhere since L63 (the closed-room card is gone); it stays routable so a page loaded
   before that deploy still forwards, and its counted rows keep their meaning. */
const placements = ["footer", "closed", "survey"] as const;
const destinations = ["askone", "claude", "chatgpt"] as const;
const redirects = new Map<string, RoomOfferRedirect>(placements.flatMap(placement => destinations.map(destination => [
  `${placement}-${destination}`,
  { placement, destination, variant: destination === "askone" ? "today" : "plugins",
    href: destination === "askone" ? roomOfferHref(placement)
      : MARKETPLACE_LISTINGS[destination === "claude" ? "claudePlugin" : "chatgpt"].url },
] as const)));

export function roomOfferRedirect(slug: string) {
  return redirects.get(slug);
}
