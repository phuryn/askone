import { cookies } from "next/headers";
import { assertSameOrigin, CrossOrigin } from "@/lib/request";
import { handOffLinkCode } from "@/lib/zoom-link-cookie";
import { redeemZoomHostHandoff } from "@/lib/zoom-host";
import { ZOOM_HANDOFF_COOKIE } from "@/lib/zoom-policy";

// A native form POST and 303 fetch a new document with the embed CSP. Client
// navigation would keep the web layout, including Clerk and Clarity, mounted.
export async function POST(request: Request) {
  try {
    await assertSameOrigin();
    if (new URL(request.url).search) return new Response(null, { status: 400 });
    const ticket = (await cookies()).get(ZOOM_HANDOFF_COOKIE)?.value;
    const redeemed = ticket && await redeemZoomHostHandoff(ticket);
    let to = redeemed ? "/embed/zoom" : "/h";
    if (redeemed && redeemed.openRoomCode) to += "?" + new URLSearchParams({ code: redeemed.openRoomCode });
    return handOffLinkCode(null, { name: ZOOM_HANDOFF_COOKIE, path: "/h", maxAge: 0, to });
  } catch (error) {
    if (error instanceof CrossOrigin) return new Response(null, { status: 403 });
    throw error;
  }
}
