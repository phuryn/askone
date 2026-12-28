import { notFound } from "next/navigation";
import { cache } from "react";
import { headers } from "next/headers";
import { EmbedControls } from "@/components/screens/EmbedSession";
import { LiveProjector } from "@/components/screens/LiveProjector";
import { embedRoomCode, embedVendor } from "@/lib/embed";
import { sharedRoomFeed } from "@/lib/rooms";
import { joinCode } from "@/lib/qr";
import { requestOrigin } from "@/lib/request";
import { roomBrandViewport } from "@/lib/room-brand-viewport";
import { wallFromFeed } from "@/lib/room-feed";

export const dynamic = "force-dynamic";
type StageProps = {
  params: Promise<{ vendor: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
};
const readStage = cache((code: string) => sharedRoomFeed(code, true));
async function stageRoom({ params, searchParams }: StageProps) {
  const vendor = embedVendor.safeParse((await params).vendor);
  const code = embedRoomCode.safeParse((await searchParams).code);
  if (!vendor.success || !code.success) return null;
  const view = await readStage(code.data);
  return view ? { vendor: vendor.data, view } : null;
}

export async function generateViewport(props: StageProps) {
  const stage = await stageRoom(props);
  return roomBrandViewport(stage?.view.feed.room.brand, { wall: true });
}

export default async function EmbedStage(props: StageProps) {
  const stage = await stageRoom(props);
  if (!stage) notFound();
  const { vendor, view } = stage;
  const origin = await requestOrigin();
  const code = view.feed.room.code;
  const join = await joinCode(`${origin}/r/${code}`, false);
  // The meeting's stage frame is taller than the wall and the page under it
  // follows the viewer's theme, so a light strip showed below a dark wall in
  // Meet (owner, 2026-10-03). The stage owns a dark ground and centres the wall.
  return <div className="stage-wall" data-theme="dark">
    {vendor === "zoom" && <EmbedControls vendor="zoom" code={code} stage origin={origin} />}
    <LiveProjector initial={wallFromFeed(view.feed, view.readAt)} readAt={view.readAt} code={join} compact nonce={(await headers()).get("x-nonce") ?? undefined} />
  </div>;
}
