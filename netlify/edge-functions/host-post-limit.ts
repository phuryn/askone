import type { Config } from "@netlify/edge-functions";

/* The host surface — the rooms list, the console, moderation: every path except
   the public room, which has its own rule (`audience-post-limit.ts`).

   60 POSTs a minute per IP is the number that was asked for (`prompts/008`).
   A POST to this origin is always a Server Action, and a Server Action is
   always a POST, so the method is the whole signature; GETs — pages,
   `router.refresh()` — are free.

   A passthrough: returning nothing sends the request on. The limit is the
   platform's, enforced before this ever runs, and a refused request gets a
   `429` without reaching Next. The function exists so the declaration has
   something to hang on. `method` and `rateLimit` exist only in this inline
   config — `netlify.toml` cannot express either. `onError: "bypass"` because a
   passthrough that fails must let the request through, never take a room down.

   `/api/*` is excluded too (release K1): the MCP transport is POST-only and
   an agent on the host's own laptop shares the host's IP, so counting its
   calls here let the agent 429 the console's Close and Approve. The API has
   its own per-token bucket in the app (`docs/architecture.md`); a third edge
   rule is not available, because two is the plan's whole budget
   (`docs/integrations.md`). Except for email Stop under the audience rule, an unauthenticated `/api` POST meets no
   edge limit, which is the same exposure as every GET: one indexed read and a
   refusal.

   `/follow/*` belongs to the audience too (Answers by email, `2026-12-17`): an
   asker confirms following there, and at an all-hands behind one office address
   thirty confirmations in a minute would otherwise refuse the host's Approve or
   Close at the edge. The route keeps its own per-account limit in the app.

   When the Clerk webhook route arrives (Phase 4), add it to `excludedPath`:
   Svix retries in bursts, and a refused webhook is a lost event. */

export const HOST_POSTS_PER_MINUTE = 60;

export default async () => {};

export const config: Config = {
  path: "/*",
  excludedPath: ["/r/*", "/embed/*", "/follow/*", "/api/*"],
  method: ["POST"],
  onError: "bypass",
  rateLimit: { windowLimit: HOST_POSTS_PER_MINUTE, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
