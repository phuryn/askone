import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { cache } from "react";
import { LiveProjector } from "@/components/screens/LiveProjector";
import { joinCode } from "@/lib/qr";
import { requestOrigin } from "@/lib/request";
import { publicWallPage } from "@/lib/rooms";
import { roomBrandViewport } from "@/lib/room-brand-viewport";
import { wallFromFeed } from "@/lib/room-feed";

/** The projector view. Public, like the room it shows: the host opens it on
 *  whatever machine drives the screen at the front of the hall, and that
 *  machine has no account.
 *
 *  It reads through the identity-free room feed. */
/** Named for the tab, because this screen spends its life on a second display
 *  where the tab strip is the only thing identifying it. It inherits the room's
 *  neutral share card. */
export const metadata = { title: "Projector", robots: { index: false, follow: false } };

export const dynamic = "force-dynamic";

type ProjectorProps = { params: Promise<{ code: string }> };
const readWall = cache((code: string) => /^[A-Za-z0-9]{6}$/.test(code) ? publicWallPage(code) : null);

export async function generateViewport({ params }: ProjectorProps) {
  const view = await readWall((await params).code);
  return roomBrandViewport(view?.feed.room.brand, { wall: true });
}

export default async function ProjectorPage({ params }: ProjectorProps) {
  const view = await readWall((await params).code);
  if (!view) notFound();

  const origin = await requestOrigin();
  const join = await joinCode(`${origin}/r/${view.feed.room.code}`, false);

  return <LiveProjector initial={wallFromFeed(view.feed, view.readAt)} readAt={view.readAt} code={join} nonce={(await headers()).get("x-nonce") ?? undefined} />;
}
