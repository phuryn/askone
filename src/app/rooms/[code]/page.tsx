import { recipientHash } from "@/lib/close-email";
import { emailConfigured } from "@/lib/mail";
import { feedOptions, type FeedOptions, type MemberFeedView } from "@/lib/feed";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { RoomBrandStyle } from "@/components/RoomBrandStyle";
import { HostRoom } from "@/components/screens/HostRoom";
import { joinCode } from "@/lib/qr";
import { requestOrigin } from "@/lib/request";
import { roomBrandViewport } from "@/lib/room-brand-viewport";
import { currentCaller } from "@/lib/session";
import { hostRoomView } from "@/lib/rooms";

/** One room, for a member of the workspace that owns it: the code, the QR, the
 *  projector, the questions, the moderation queue, and — for an administrator —
 *  the control that stops or restarts participation.
 *
 *  A room belonging to someone else 404s exactly like a code that is not a
 *  room: `hostRoomView` resolves the room first and checks membership of the
 *  workspace that owns it (`AGENTS.md § 1.1`). */
export const metadata = { robots: { index: false, follow: false } };

export const dynamic = "force-dynamic";

type RoomProps = { params: Promise<{ code: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const readHostRoom = cache(async (code: string, sort: FeedOptions["sort"], cursor: FeedOptions["cursor"],
  feedView: MemberFeedView) => {
  const caller = await currentCaller();
  const view = caller ? await hostRoomView(code, { sort, cursor }, feedView) : null;
  return { caller, view };
});

async function requestRoom({ params, searchParams }: RoomProps) {
  const [{ code }, query] = await Promise.all([params, searchParams]);
  const feedView: MemberFeedView = query.view === "audience" || query.view === "answered" || query.view === "earlier" ? query.view : "moderate";
  const options = feedOptions(query, feedView);
  const room = /^[A-Za-z0-9]{6}$/.test(code)
    ? await readHostRoom(code, options.sort, options.cursor, feedView)
    : null;
  return { code, feedView, options, room };
}

export async function generateViewport(props: RoomProps) {
  const { room } = await requestRoom(props);
  return roomBrandViewport(room?.view?.brand);
}

export default async function HostRoomPage(props: RoomProps) {
  const { code, feedView, options, room } = await requestRoom(props);
  if (!room) notFound();
  const { caller, view } = room;
  // Back to this room after sign-in: every API and MCP reply's `host_url` and
  // the close email link here (`clerk-production` skill,
  // sessions-and-front-door.md; 2026-11-07 adoption pass).
  if (!caller) redirect(`/sign-in?redirect_url=${encodeURIComponent(`/rooms/${code}`)}`);

  if (!view) notFound();
  // The close-email receipt arrives with the view, read in the same parallel
  // batch rather than after it.
  const receipt = view.closeReceipt;
  const isCloser = receipt?.recipient_hash === recipientHash(caller.userId);
  const origin = await requestOrigin();
  const join = await joinCode(`${origin}/r/${view.room.code}`);

  return <>
    <RoomBrandStyle brand={view.brand} />
    <HostRoom
      answersByEmail={view.answersByEmail}
      discussion={view.discussion}
      timing={view.timing}
      emailQueueEnabled={view.emailQueueEnabled}
      readyAnswers={view.readyAnswers}
      room={view.room}
      nextSession={view.nextSession}
      questions={view.questions}
      aiRejectedQuestions={view.aiRejectedQuestions}
      aiRejectedCount={view.aiRejectedCount}
      roomRejectedCount={view.roomRejectedCount}
      earlier={view.earlier}
      questionSnapshot={view.questionSnapshot}
      upNextId={view.upNextId}
      aiReviewProgress={view.aiReviewProgress}
      aiModerationPaused={view.aiModerationPaused}
      surveys={view.surveys}
      report={view.report}
      options={options}
      view={feedView}
      nextCursor={view.nextCursor}
      workspace={view.workspace}
      code={join}
      emailSent={receipt?.status === "sent"}
      canRetryEmail={isCloser}
      reminder={isCloser ? view.reminder : undefined}
      emailConfigured={emailConfigured()}
    />
  </>;
}
