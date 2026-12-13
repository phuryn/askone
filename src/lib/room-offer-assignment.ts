import "server-only";
import { randomInt } from "node:crypto";
import type { RoomOfferVariant } from "./room-offer";

export function drawRoomOffer(random: (upperBound: number) => number = randomInt): RoomOfferVariant {
  return random(2) === 0 ? "today" : "plugins";
}
