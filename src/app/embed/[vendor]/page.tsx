import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { RoomBrandStyle } from "@/components/RoomBrandStyle";
import { EmbedControls } from "@/components/screens/EmbedSession";
import { MeetStartPanel } from "@/components/screens/MeetStartPanel";
import { ZoomHostPanel, ZoomStartPanel } from "@/components/screens/ZoomHostPanel";
import { RoomPage } from "@/components/screens/RoomPage";
import { embedBase, embedPickerPath, embedRoomCode, embedVendor } from "@/lib/embed";
import { feedOptions } from "@/lib/feed";
import { meetSignInClientId } from "@/lib/google-sign-in";
import { requestOrigin } from "@/lib/request";
import { roomView } from "@/lib/rooms";
import { demoRoomCode } from "@/lib/demo-config";
import { roomBrandViewport } from "@/lib/room-brand-viewport";
import { currentZoomHost, zoomHostPanel, zoomHostSurveys, zoomOpenRoom, zoomRetainedRoomCount, ZoomHostRequired, ZoomResourceNotFound } from "@/lib/zoom-host";

export const dynamic = "force-dynamic";
type EmbedProps = {
  params: Promise<{ vendor: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const privatePanel = cache(async (code: string) => {
  try {
    const [panel, surveys] = await Promise.all([zoomHostPanel(code), zoomHostSurveys(code)]);
    return { panel, surveys };
  } catch (error) {
    // A code is public. Only ownership grants the private panel.
    if (!(error instanceof ZoomHostRequired || error instanceof ZoomResourceNotFound)) throw error;
    return null;
  }
});

const audiencePanel = cache(async (code: string, sort: string | undefined, cursor: string | undefined, feedView: "audience" | "answered") => {
  const options = feedOptions({ sort, cursor }, feedView);
  return { view: await roomView(code, options, feedView), options, feedView };
});

function readAudience(code: string, query: Awaited<EmbedProps["searchParams"]>) {
  return audiencePanel(code, typeof query.sort === "string" ? query.sort : undefined,
    typeof query.cursor === "string" ? query.cursor : undefined, query.view === "answered" ? "answered" : "audience");
}

export async function generateViewport({ params, searchParams }: EmbedProps) {
  const [route, query] = await Promise.all([params, searchParams]);
  const code = embedRoomCode.safeParse(query.code);
  if (!embedVendor.safeParse(route.vendor).success || !code.success) return {};
  if (query.via !== "invite" && await privatePanel(code.data)) return {};
  const { view } = await readAudience(code.data, query);
  return roomBrandViewport(view?.room.brand, { embed: true });
}

export default async function EmbedRoom({ params, searchParams }: EmbedProps) {
  const vendor = embedVendor.safeParse((await params).vendor);
  if (!vendor.success) notFound();
  const query = await searchParams;
  // Addresses the meeting panel shows as text (the join link, the projector,
  // Privacy and Terms) are this request's own, as the console and wall print theirs.
  const origin = await requestOrigin();
  if (query.code === undefined) {
    // The host credential is per surface: Zoom's context on /embed/zoom, the
    // Google sign-in on /embed/meet (owner, 2026-10-02).
    if (await currentZoomHost()) {
      const [openRoom, roomCount] = await Promise.all([zoomOpenRoom(), zoomRetainedRoomCount()]);
      return <ZoomStartPanel openRoom={openRoom} roomCount={roomCount} vendor={vendor.data} origin={origin} />;
    }
    const googleClient = vendor.data === "meet" && query.choose === undefined ? meetSignInClientId() : null;
    if (googleClient) return <MeetStartPanel clientId={googleClient} origin={origin} />;
    return <EmbedControls vendor={vendor.data} origin={origin} />;
  }
  const code = embedRoomCode.safeParse(query.code);
  // Not a room code at all — Zoom hangs its OAuth authorization code on this
  // very URL. Send the panel to its own picker without it, rather than 404ing
  // an install (`embedPickerPath`). A well-formed code still 404s below when
  // no such room exists.
  if (!code.success) redirect(embedPickerPath(vendor.data, query));
  // An attendee the meeting carried here never gets host controls, even on a
  // browser that holds a host credential for this room.
  if (query.via !== "invite") {
    const owned = await privatePanel(code.data);
    if (owned) return <ZoomHostPanel key={code.data} {...owned} vendor={vendor.data} origin={origin} />;
  }
  const { view, options, feedView } = await readAudience(code.data, query);
  if (!view) notFound();
  return <>
    {view.room.brand && <RoomBrandStyle brand={view.room.brand} />}
    {/* Reached by an attendee, and by anyone this browser cannot show as the
        room's host: a lapsed or other host credential, a member who opened an
        organization room by code. A closed room makes Back to start the
        toolbar's one primary (`EmbedControls`). */}
    <EmbedControls vendor={vendor.data} code={view.room.code} closed={view.room.status === "closed"} origin={origin} />
    <RoomPage {...view} code={view.room.code} options={options} view={feedView} embed demo={view.room.code === demoRoomCode()}
      basePath={embedBase(vendor.data, view.room.code, query)} />
  </>;
}
