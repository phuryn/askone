import { redirect } from "next/navigation";
import { HostRooms } from "@/components/screens/HostRooms";
import { BrandBanner } from "@/components/screens/BrandBanner";
import { RoomBrandStyle } from "@/components/RoomBrandStyle";
import { LEAN_COFFEE } from "@/lib/room-discussion";
import { showBrandBanner } from "@/lib/branding";
import { roomBrandViewport } from "@/lib/room-brand-viewport";
import { currentWorkspace, listRooms, openDueRoomsForList, requestSignupSource } from "@/lib/rooms";
import { hasSignupSource, signupHref, withoutSignupSource } from "@/lib/signup-source";
import { memberBrand, workspaceBrand } from "@/lib/workspace-brand";

/** The console shows counts that move while the host watches them. */
export const dynamic = "force-dynamic";

/** `robots.txt` disallows `/rooms/` — with the slash, which does not match
 *  `/rooms` itself, so the dashboard was the one member screen a crawler was
 *  still invited to. Nothing leaks either way (a stranger is redirected to
 *  sign-in), but a member surface has no business in a search result. */
export const metadata = { title: "Your rooms", robots: { index: false, follow: false } };

export async function generateViewport() {
  const current = await currentWorkspace();
  return roomBrandViewport(current && await memberBrand(current.workspace, current.caller, current.entitlements));
}

const SIGN_IN = "/sign-in?redirect_url=%2Frooms";

/** The workspace's rooms. This page checks the caller and every row it shows
 *  came out of a query scoped to the caller's workspace.
 *
 *  A moderator lands here too — `room:read` is the permission, and the controls
 *  that open and close rooms are gated separately on `room:manage`. */
export default async function RoomsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const leanCoffee = query.new === "1" && query.preset === "lean-coffee";
  const signIn = leanCoffee
    ? `/sign-in?redirect_url=${encodeURIComponent(signupHref(LEAN_COFFEE.href, await requestSignupSource()))}`
    : SIGN_IN;
  const cursor = typeof query.after === "string" ? query.after : null;
  const current = await currentWorkspace();
  if (!current) redirect(signIn);
  // The sign-up source rides here in the return address only so that the
  // first render can count it (`callerWorkspace`, through the proxy's header).
  // It has been counted by now, so drop it before anything renders: the
  // dashboard's address, its history entry and Clarity's page address never
  // carry it beside the member's own rooms.
  if (hasSignupSource(query)) redirect(withoutSignupSource(query));
  // A visit to the list opens its due rooms. A Link prefetch of `/rooms` may do
  // the same a moment early; the rooms are due either way (`2026-12-25`).
  await openDueRoomsForList(current);
  const maySeeBanner = showBrandBanner(current.view.canManage, current.entitlements.branding, null, null);
  const [rooms, branding, brand] = await Promise.all([
    listRooms(cursor, current),
    maySeeBanner ? workspaceBrand(current.workspace, current.caller) : null,
    memberBrand(current.workspace, current.caller, current.entitlements),
  ]);
  if (!rooms) redirect(signIn);

  return <>
    <RoomBrandStyle brand={brand} />
    <HostRooms
      leanCoffee={leanCoffee}
      startNew={current.view.canManage && query.new === "1"}
      lastAnswersByEmail={rooms.lastAnswersByEmail}
      open={rooms.open}
      prepared={rooms.prepared}
      reopening={rooms.reopening}
      closed={rooms.closed}
      closedCount={rooms.closedCount}
      workspace={rooms.workspace}
      cursor={cursor}
      nextCursor={rooms.nextCursor}
      promotion={showBrandBanner(current.view.canManage, current.entitlements.branding,
        branding?.banner_dismissed_at ?? null, branding?.saved_at ?? null)
        ? <BrandBanner key={current.workspace.id} organization={current.view.organization} /> : null}
    />
  </>;
}
