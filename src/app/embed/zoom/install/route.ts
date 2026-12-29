import { NextResponse, type NextRequest } from "next/server";
import { requestOrigin } from "@/lib/request";

// A tokenless installation landing, not a login or account-linking endpoint.
// Never interpret an OAuth code as a public room code, reflect it, or store it.
export function GET(_request: NextRequest) {
  // A bare target lets Netlify reattach the incoming OAuth query.
  const response = NextResponse.redirect(new URL("/embed/zoom?installed=1", requestOrigin()), 303);
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
