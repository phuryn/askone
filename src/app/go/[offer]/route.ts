import { after } from "next/server";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { ROOM_OFFER_EXPERIMENT, roomOfferRedirect } from "@/lib/room-offer";

const noCache = { "Cache-Control": "no-store", "Netlify-CDN-Cache-Control": "no-store" };

export async function GET(request: Request, { params }: { params: Promise<{ offer: string }> }) {
  const target = roomOfferRedirect((await params).offer);
  if (!target) return new Response(null, { status: 404, headers: noCache });
  const speculative = [request.headers.get("sec-purpose"), request.headers.get("purpose")]
    .some(header => header?.toLowerCase().includes("prefetch"));
  const fetchMode = request.headers.get("sec-fetch-mode");
  if (ROOM_OFFER_EXPERIMENT && request.method === "GET" && !speculative && (!fetchMode || fetchMode === "navigate")) {
    try { after(() => countClick(target)); }
    catch { console.warn("Room offer click count failed."); }
  }
  const location = new URL(target.href, env().APP_URL).href;
  return new Response(null, { status: 302, headers: { ...noCache, Location: location } });
}

async function countClick(target: NonNullable<ReturnType<typeof roomOfferRedirect>>) {
  try {
    const { error } = await db().rpc("count_room_offer", {
      p_variant: target.variant, p_placement: target.placement, p_destination: target.destination,
    });
    if (error) throw error;
  } catch {
    console.warn("Room offer click count failed.");
  }
}
