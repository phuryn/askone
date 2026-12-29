import "server-only";
import { NextResponse } from "next/server";
import { requestOrigin } from "./request";

/* Both links that leave the Zoom panel — keep (`/k/<code>`) and host
   controls (`/h/<code>`) — arrive the same way: the code is in the path,
   because Zoom's `openUrl` is reported to drop query strings, and the first
   response moves it into a short-lived HttpOnly cookie and redirects to a
   clean address. So the code leaves the address bar, the history entry and
   any referrer before a page renders. This GET never spends the code: link
   scanners and browser prefetch issue GETs too, and a single-use code they
   consumed would be gone before the person clicked. */
export function handOffLinkCode(code: string | null, cookie: {
  name: string; path: string; maxAge: number; to: string;
}): NextResponse {
  const destination = new URL(cookie.to, requestOrigin());
  const response = NextResponse.redirect(destination, 303);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  // Lax so Clerk's top-level redirects return it to /keep. Localhost is the
  // HTTP browser harness; deployed URLs require Secure.
  response.cookies.set(cookie.name, code ?? "", {
    httpOnly: true, sameSite: "lax", secure: destination.protocol === "https:", path: cookie.path,
    // Next can drop Max-Age=0 when merging the host cookie into this redirect.
    // An explicit expiry survives that merge.
    ...(code ? { maxAge: cookie.maxAge } : { maxAge: 0, expires: new Date(0) }),
  });
  return response;
}
