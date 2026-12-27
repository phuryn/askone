import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { PresenterScreen } from "@/components/screens/PresenterScreen";
import { resolvePresenter } from "@/lib/presenter";
import { joinCode } from "@/lib/qr";
import { requestOrigin } from "@/lib/request";
import { roomBrandViewport } from "@/lib/room-brand-viewport";
import { openScheduledRoom, presenterSnapshot } from "@/lib/rooms";

export const metadata = { title: "Projector", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ code: string }> };
const readWall = cache(async (code: string) => {
  const presenter = await resolvePresenter(code);
  if (!presenter) return null;
  await openScheduledRoom(presenter);
  return presenterSnapshot(presenter.room.code, presenter.room.id);
});

export async function generateViewport({ params }: Props) {
  const view = await readWall((await params).code);
  return roomBrandViewport(view?.room.brand, { wall: true });
}

export default async function PresentPage({ params }: Props) {
  const view = await readWall((await params).code);
  if (!view) notFound();
  const [origin, requestHeaders] = await Promise.all([requestOrigin(), headers()]);
  const code = await joinCode(`${origin}/r/${view.room.code}`, false);
  return <PresenterScreen initial={view} code={code} nonce={requestHeaders.get("x-nonce") ?? undefined} />;
}
