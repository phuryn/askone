import { notFound } from "next/navigation";
import { cache } from "react";
import { RoomBrandStyle } from "@/components/RoomBrandStyle";
import { ProjectorScreen } from "@/components/screens/ProjectorScreen";
import { joinCode } from "@/lib/qr";
import { requestOrigin } from "@/lib/request";
import { projectorView } from "@/lib/rooms";
import { roomBrandViewport } from "@/lib/room-brand-viewport";

/** The projector view. Public, like the room it shows: the host opens it on
 *  whatever machine drives the screen at the front of the hall, and that
 *  machine has no account.
 *
 *  It reads through `projectorView`, which takes no cookie — **not** `roomView`,
 *  which shows a visitor their own waiting question and would therefore put it
 *  on the wall whenever the projector is opened in a browser that had joined
 *  the room (`src/lib/rooms.ts`). */
/** Named for the tab, because this screen spends its life on a second display
 *  where the tab strip is the only thing identifying it. It inherits the room's
 *  neutral share card. */
export const metadata = { title: "Projector", robots: { index: false, follow: false } };

export const dynamic = "force-dynamic";

type ProjectorProps = { params: Promise<{ code: string }> };
const readWall = cache((code: string) => /^[A-Za-z0-9]{6}$/.test(code) ? projectorView(code) : null);

export async function generateViewport({ params }: ProjectorProps) {
  const view = await readWall((await params).code);
  return roomBrandViewport(view?.room.brand, { wall: true });
}

export default async function ProjectorPage({ params }: ProjectorProps) {
  const view = await readWall((await params).code);
  if (!view) notFound();

  const origin = await requestOrigin();
  const join = await joinCode(`${origin}/r/${view.room.code}`, false);

  return <>{view.room.brand && <RoomBrandStyle brand={view.room.brand} />}
    <ProjectorScreen room={view.room} questions={view.questions} surveys={view.surveys} code={join} />
  </>;
}
