import "server-only";
import { BlockList, isIP } from "node:net";
import { z } from "zod";

/* Only ChatGPT may call the plugin's tools. OpenAI publishes the ranges its
   connectors and plugins call from (https://developers.openai.com/api/docs/guides/ip-addresses)
   and says to fetch them regularly. A tool call from anywhere else is refused,
   so the `openai/subject` it carries is OpenAI's statement, not a caller's
   claim; discovery answers anyone (`src/lib/chatgpt-plugin.ts`). Fails closed:
   with no list loaded, no address is in range.
   (ChatGPT also presents an OpenAI-managed client certificate, which Netlify
   cannot check for us; the ranges are the check this stack can make.) */

export const CHATGPT_RANGES_URL = "https://openai.com/chatgpt-connectors.json";
const REFRESH_MS = 60 * 60 * 1000;

const RETRY_MS = 60_000;
const rangesSchema = z.object({ prefixes: z.array(z.unknown()).min(1).max(10_000) });
const entry = z.object({ ipv4Prefix: z.unknown().optional(), ipv6Prefix: z.unknown().optional() });
let cached: { list: BlockList; at: number } | null = null;
let retryAt = 0;
let pending: Promise<void> | null = null;

/** A single bad prefix must neither widen the list nor discard valid neighbors. */
export function chatGptRanges(json: unknown): BlockList {
  const list = new BlockList();
  for (const prefix of rangesSchema.parse(json).prefixes) {
    const row = entry.safeParse(prefix);
    if (!row.success) continue;
    for (const family of [4, 6] as const) {
      const value = family === 4 ? row.data.ipv4Prefix : row.data.ipv6Prefix;
      if (typeof value !== "string") continue;
      const match = /^([^/\s%]+)\/(\d{1,3})$/.exec(value);
      if (!match || isIP(match[1]) !== family) continue;
      const length = Number(match[2]);
      if (family === 4 ? length < 8 || length > 32 : length < 16 || length > 128) continue;
      list.addSubnet(match[1], length, family === 4 ? "ipv4" : "ipv6");
    }
  }
  return list;
}

async function refresh(now: number, fetcher: typeof fetch) {
  try {
    const response = await fetcher(CHATGPT_RANGES_URL, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error("Address list unavailable");
    const list = chatGptRanges(await response.json());
    if (!list.rules.length) throw new Error("No usable prefixes");
    cached = { list, at: now };
    retryAt = 0;
  } catch {
    // Keep the last good list indefinitely. A cold instance refuses tools.
    retryAt = now + RETRY_MS;
  }
}

export async function isChatGptAddress(address: string, now = Date.now(), fetcher: typeof fetch = fetch): Promise<boolean> {
  const family = isIP(address);
  if (!family) return false;
  if ((!cached || now - cached.at > REFRESH_MS) && now >= retryAt) {
    pending ??= refresh(now, fetcher).finally(() => { pending = null; });
    await pending;
  }
  return cached?.list.check(address, family === 4 ? "ipv4" : "ipv6") ?? false;
}

/** Tests only. */
export function resetChatGptRanges(): void { cached = null; retryAt = 0; pending = null; }
