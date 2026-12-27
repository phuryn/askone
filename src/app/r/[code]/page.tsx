import { feedOptions, type PhoneFeedView } from "@/lib/feed";
import { cache } from "react";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { RoomPage } from "@/components/screens/RoomPage";
import { audienceRoomPage } from "@/lib/rooms";
import { demoRoomCode } from "@/lib/demo-config";
import { roomBrandViewport } from "@/lib/room-brand-viewport";
import { ROOM_OFFER_SHOWN, roomOfferEligible } from "@/lib/room-offer";

/** A live room is never a cached page: every render asks the database.
 *  `cookies()` already makes it dynamic; this says so out loud.
 *
 *  The share card is deliberately **neutral** — no code, no room name, no host,
 *  no counts (owner, `2026-09-18`; the drawing and the reasons are in
 *  `opengraph-image.tsx` beside this file). It is static rather than derived
 *  from the room for a second reason worth stating where someone might undo it:
 *  a preview is read out of the **first server response**, so anything
 *  room-specific here would have to be fetched before the page streams, on the
 *  hot public path, for every scraper that ever touches the link. Static costs
 *  nothing and cannot leak.
 *
 *  `noindex` stays: a room's code is the only thing protecting it (`§ 1.1`), so
 *  a crawler must never turn one into a search result. Not indexing and
 *  previewing well are different things — the audience is handed this link. */
const JOIN = "Ask a question and upvote the ones you want answered. No account needed.";

export const metadata = {
  title: "Join the Q&A",
  description: JOIN,
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

type RoomProps = { params: Promise<{ code: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const readRoom = cache(async (code: string, sort: string | undefined, cursor: string | undefined, feedView: PhoneFeedView) => {
  const options = feedOptions({ sort, cursor }, feedView);
  const page = /^[A-Za-z0-9]{6}$/.test(code) ? await audienceRoomPage(code, options, feedView) : null;
  return { view: page?.feed, follow: page?.follow, opening: page?.nextOpening, earlier: page?.earlier, options, feedView };
});

async function requestRoom({ params, searchParams }: RoomProps) {
  const [{ code }, query] = await Promise.all([params, searchParams]);
  return readRoom(code, typeof query.sort === "string" ? query.sort : undefined,
    typeof query.cursor === "string" ? query.cursor : undefined,
    query.view === "answered" || query.view === "earlier" ? query.view : "audience");
}

export async function generateViewport(props: RoomProps) {
  const { view } = await requestRoom(props);
  return roomBrandViewport(view?.room.brand);
}

/** The public room page. No account, no sign-in, nothing to install.
 *  An unknown code and a closed one look the same from outside (`§ 1.1`). */
export default async function Room(props: RoomProps) {
  const { view, follow, opening, earlier, options, feedView } = await requestRoom(props);
  if (!view) notFound();

  /* Compared against the room's canonical code from the view, never the one in
     the URL: the route admits mixed case, so `/r/abc123` is the same room and
     must carry the same banner. */
  const demo = view.room.code === demoRoomCode();
  const offer = roomOfferEligible({ branded: view.room.branded, demo, embed: false }) ? ROOM_OFFER_SHOWN : undefined;

  return (
    <RoomPage
      key={view.room.code}
      code={view.room.code}
      room={view.room}
      questions={view.questions}
      view={feedView}
      answeredCount={view.answeredCount}
      surveys={view.surveys}
      options={options}
      nextCursor={view.nextCursor}
      visitorName={view.visitorName}
      hasVisitorCookie={view.hasVisitorCookie}
      banned={view.banned}
      banExpiresAt={view.banExpiresAt}
      nameBlockedUntil={view.nameBlockedUntil}
      waitingOnModeration={view.waitingOnModeration}
      initialFeed={view}
      opening={opening}
      earlier={earlier}
      followMode={follow}
      brandNonce={(await headers()).get("x-nonce") ?? undefined}
      demo={demo}
      offer={offer}
    />
  );
}
