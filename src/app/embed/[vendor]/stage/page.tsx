import { notFound } from "next/navigation";
import { cache } from "react";
import { RoomBrandStyle } from "@/components/RoomBrandStyle";
import { EmbedControls } from "@/components/screens/EmbedSession";
import { ProjectorScreen } from "@/components/screens/ProjectorScreen";
import { embedRoomCode, embedVendor } from "@/lib/embed";
import { projectorView } from "@/lib/rooms";
import { joinCode } from "@/lib/qr";
import { requestOrigin } from "@/lib/request";
import { roomBrandViewport } from "@/lib/room-brand-viewport";

export const dynamic = "force-dynamic";
type StageProps = {
  params: Promise<{ vendor: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
};
const readStage = cache(projectorView);
async function stageRoom({ params, searchParams }: StageProps) {
  const vendor = embedVendor.safeParse((await params).vendor);
  const code = embedRoomCode.safeParse((await searchParams).code);
  if (!vendor.success || !code.success) return null;
  const view = await readStage(code.data);
  return view ? { vendor: vendor.data, view } : null;
}

export async function generateViewport(props: StageProps) {
  const stage = await stageRoom(props);
  return roomBrandViewport(stage?.view.room.brand, { wall: true });
}

export default async function EmbedStage(props: StageProps) {
  const stage = await stageRoom(props);
  if (!stage) notFound();
  const { vendor, view } = stage;
  const origin = await requestOrigin();
  const join = await joinCode(`${origin}/r/${view.room.code}`, false);
  // The meeting's stage frame is taller than the wall and the page under it
  // follows the viewer's theme, so a light strip showed below a dark wall in
  // Meet (owner, 2026-10-03). The stage owns a dark ground and centres the wall.
  return <div className="stage-wall" data-theme="dark">
    {view.room.brand && <RoomBrandStyle brand={view.room.brand} />}
    {vendor === "zoom" && <EmbedControls vendor="zoom" code={view.room.code} stage origin={origin} />}
    <ProjectorScreen {...view} code={join} compact />
  </div>;
}
