import { redirect } from "next/navigation";
import { Empty, EmptyBody, EmptyTitle, Screen } from "@/components/kit";
import { FollowReview } from "@/components/screens/FollowReview";
import { ANSWER_EMAIL } from "@/lib/room-copy";
import { followReviewer, reviewFollow } from "@/lib/follow";
import { currentCaller } from "@/lib/session";
import { verifiedEmail } from "@/lib/organization-service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Follow your questions", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function FollowPage() {
  const proof = await reviewFollow();
  if (!proof) return <Screen><Empty center middle>
    <EmptyTitle small>Following is unavailable</EmptyTitle>
    <EmptyBody>Check whether your room already shows Following. Otherwise, allow cookies and choose {ANSWER_EMAIL.follow} again if the room still offers it.</EmptyBody>
  </Empty></Screen>;
  const caller = await currentCaller();
  if (!caller) redirect("/sign-up?redirect_url=%2Ffollow");
  return <FollowReview room={proof.room} email={await verifiedEmail(caller.userId)}
    reviewer={followReviewer(proof.hash, caller.userId)} />;
}
