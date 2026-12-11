import "server-only";
import { parseServerEnv, type ServerEnv } from "./env-schema";

/* The parsed environment. Server-only: nothing here may reach a client bundle.
   Parsed once, on first read, so a missing variable fails the first request
   loudly rather than silently producing `undefined` deep inside a query. */

let parsed: ServerEnv | null = null;

export function env(): ServerEnv {
  // The direct reads override runtime metadata with Next's build values.
  if (!parsed) parsed = parseServerEnv({ ...process.env,
    NETLIFY: process.env.NETLIFY, DEPLOY_PRIME_URL: process.env.DEPLOY_PRIME_URL });
  return parsed;
}
