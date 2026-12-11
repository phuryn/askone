/* The origin check on every mutation (`AGENTS.md § 1.2`).

   Next verifies Origin against Host for Server Actions on its own. This check
   also applies to route handlers. The request-reading wrapper lives in
   `request.ts` and validates the transport host against the deployment origin.

   Fetch metadata decides first. The browser sets `Sec-Fetch-Site` whatever the
   referrer policy, and a page's script cannot set it; `Origin` is `null` on a
   form post from a page served with `Referrer-Policy: no-referrer` (every
   `/embed` page, `next.config.ts`) or from a sandboxed frame, so an Origin-only
   check refuses every real person there while a unit test with a tidy Origin
   stays green. A concrete Origin must match the configured origin, including
   its scheme, regardless of fetch metadata.
   (`2026-10-03`, the Meet sign-in outage, whose repair lived only in a route
   since deleted; `2026-11-07`, the `saas-authorization` skill's
   threat-model.md § The origin check, applied to the shared check.) */

export function isSameOrigin(origin: string | null, expectedOrigin: string, fetchSite: string | null = null): boolean {
  if (fetchSite !== null && fetchSite !== "same-origin") return false;
  if (origin === null || origin === "null") return fetchSite === "same-origin";
  return origin === expectedOrigin;
}
