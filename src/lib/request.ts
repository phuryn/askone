import "server-only";
import { headers } from "next/headers";
import { env } from "./env";
import { isSameOrigin } from "./origin";

/* Reading the request, in one place. */

export class CrossOrigin extends Error {}

/** Forwarded host can tighten the check for Next compatibility. The expected
 *  public origin comes from deployment configuration. */
export async function assertSameOrigin(): Promise<void> {
  const h = await headers();
  const expected = new URL(requestOrigin());
  // Match Next's choice of transport host without using it to select an origin.
  const host = h.get("x-forwarded-host")?.split(",", 1)[0].trim() || h.get("host");
  if (host !== expected.host || !isSameOrigin(h.get("origin"), expected.origin, h.get("sec-fetch-site"))) {
    throw new CrossOrigin("Request is not from the configured origin");
  }
}

/** The public address for sharing, including the primary URL of a Netlify
 *  preview. Request headers cannot change the URL shown in links or QR codes. */
export function requestOrigin(): string {
  const { APP_URL, DEPLOY_PRIME_URL } = env();
  return new URL(DEPLOY_PRIME_URL || APP_URL).origin;
}
