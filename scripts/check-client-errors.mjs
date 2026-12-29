import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(process.env.NEXT_DIST_DIR || ".next", "static");
const chunks = readdirSync(root, { recursive: true }).filter(file => /\.m?js$/.test(file));
if (!chunks.length) throw new Error("Missing browser build in " + root);
for (const file of chunks) {
  // A case-insensitive substring alone also matches Clerk's getClerkJsEntryChunk.
  if (/\bsentry\b|__sentry|sentry_|sentry-|sentry\.io/i.test(readFileSync(join(root, file), "utf8"))) {
    throw new Error("Unexpected Sentry reference in browser chunk " + file);
  }
}
console.log("Checked " + chunks.length + " browser chunks for Sentry.");
