import { MARKETPLACE_LISTINGS } from "./marketplace";

export const ROOM_OFFER_EXPERIMENT = true;
export type RoomOfferVariant = "today" | "plugins";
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
