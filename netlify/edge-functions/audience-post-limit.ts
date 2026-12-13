import type { Config } from "@netlify/edge-functions";

/* The audience surface: public rooms and meeting embeds.

   3,000 POSTs a minute per IP lets 1,000 phones sharing one venue address
   bootstrap once and send two actions in the same minute. Per-actor limits
   inside the actions apply independently (`docs/architecture.md`).

   Same shape as `host-post-limit.ts`; see there for why a passthrough, why
   inline config, and why `onError: "bypass"`. */

export const AUDIENCE_POSTS_PER_MINUTE = 3000;

export default async () => {};

export const config: Config = {
  path: ["/r/*", "/embed/*"],
  method: ["POST"],
  onError: "bypass",
  rateLimit: { windowLimit: AUDIENCE_POSTS_PER_MINUTE, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
