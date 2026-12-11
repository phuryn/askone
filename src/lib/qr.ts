import "server-only";
import QRCode from "qrcode";
import { joinCodePicture, type JoinCodePicture } from "./qr-picture";

/* The join link as a thing a room full of people can point a camera at.

   Made on the server and inlined into the page: no request to a third party,
   nothing about our rooms leaving the origin, and a projector with no network
   of its own still shows it.

   The screen version is returned as an SVG **path**, not as markup — the kit
   draws it in React, so no generated HTML is ever injected into a page
   (`AGENTS.md § 1.2`). The download is a PNG, where the two colours have to be
   literals. The narrow PNG constants below are checked against both token sets.

   Dark modules on a light ground, always: an inverted code is legal and some
   scanners still refuse it. */

export type JoinCode = JoinCodePicture & {
  /** A PNG data URL, big enough to print or drop into a slide. */
  png: string;
};

export const QR_PNG_COLORS = { dark: "#121016", light: "#F1EEF6" } as const;

const cache = new Map<string, Promise<JoinCode>>();
export async function joinCode(url: string, download = true): Promise<JoinCode> {
  const key = `${download}:${url}`;
  const existing = cache.get(key);
  if (existing) return existing;
  if (cache.size >= 100) cache.delete(cache.keys().next().value!);
  const value = makeCode(url, download).catch(error => { cache.delete(key); throw error; });
  cache.set(key, value);
  return value;
}
/** For a link that carries a one-time code: drawn fresh and never cached,
 *  because the join-code cache above would keep live codes in memory. */
export function oneTimeLinkCode(url: string): Promise<JoinCode> {
  return makeCode(url, false);
}
async function makeCode(url: string, download: boolean): Promise<JoinCode> {
  const picture = joinCodePicture(url);
  const png = download ? await QRCode.toDataURL(url, {
    width: 1024,
    margin: picture.quiet,
    errorCorrectionLevel: "M",
    color: QR_PNG_COLORS,
  }) : "";

  return { ...picture, png };
}
