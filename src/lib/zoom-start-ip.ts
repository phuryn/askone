import "server-only";
import { isIP } from "node:net";
import { isLoopbackUrl, isNetlify, type ServerEnv } from "./env-schema";

export type ClientIpHeader = "x-nf-client-connection-ip" | "cf-connecting-ip";

/** Use the hosting edge's validated address. A self-hosted Cloudflare origin
 * must be reachable solely through that edge. Loopback uses a fixed local
 * address. A deployment without a usable address fails closed. */
export function zoomStartIp(headers: Headers, config: Pick<ServerEnv, "APP_URL" | "TRUSTED_CLIENT_IP_HEADER" | "NETLIFY">): string | null {
  const netlify = isNetlify(config);
  const trusted: ClientIpHeader | null = netlify ? "x-nf-client-connection-ip"
    : config.TRUSTED_CLIENT_IP_HEADER === "cf-connecting-ip" ? "cf-connecting-ip" : null;
  const supplied = trusted && headers.get(trusted)?.trim();
  if (supplied && isIP(supplied)) {
    if (isIP(supplied) === 4) return supplied;
    const canonical = new URL(`http://[${supplied}]/`).hostname.slice(1, -1);
    const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(canonical);
    if (mapped) {
      const a = parseInt(mapped[1], 16), b = parseInt(mapped[2], 16);
      return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
    }
    return canonical;
  }
  return !netlify && isLoopbackUrl(config.APP_URL) ? "127.0.0.1" : null;
}
