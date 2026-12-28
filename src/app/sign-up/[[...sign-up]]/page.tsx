import { ACTIVE_ROOM_DEFINITION } from "@/lib/room-schedule";
import type { Metadata } from "next";
import { SignUp } from "@clerk/nextjs";
import { Empty, EmptyBody, EmptyFine, EmptyTitle, Screen } from "@/components/kit";
import { FREE } from "@/lib/plan";
import { isFollowReturn, leanCoffeeReturn } from "@/lib/embed-policy";
import { followAuthSubtitle } from "@/lib/room-copy";

/** The other half of Clerk's own flow, on the same screen shape. `noindex` for
 *  the same reason as sign-in. */
export const metadata: Metadata = {
  title: "Start free",
  description: "Create an account and open your first room. Your audience never needs one.",
  robots: { index: false, follow: true },
};
export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ redirect_url?: string }> }) {
  const target = (await searchParams).redirect_url;
  const keeping = target === "/keep";
  const following = isFollowReturn(target);
  const preset = leanCoffeeReturn(target);
  return (
    <Screen>
      <Empty center middle>
        <EmptyTitle>{following ? "Create an account to follow your questions." : keeping ? "Create an account to keep your rooms." : "Open your first room."}</EmptyTitle>
        <EmptyBody>
          {following ? followAuthSubtitle("signing up")
            : keeping ? "After signing up, choose your organization and confirm to keep your rooms."
            : <>Your audience can join with a six-character code and ask questions without an account.</>}
        </EmptyBody>
        <SignUp appearance={{ options: { showOptionalFields: true } }}
          {...(following ? { signInUrl: "/sign-in?redirect_url=%2Ffollow", forceRedirectUrl: "/follow", signInForceRedirectUrl: "/follow" }
            : preset ? {
              signInUrl: `/sign-in?redirect_url=${encodeURIComponent(preset)}`,
              forceRedirectUrl: preset, signInForceRedirectUrl: preset,
            }
            : keeping ? { forceRedirectUrl: "/keep", signInForceRedirectUrl: "/keep" } : {})} />
        {!following && <EmptyFine>
          {FREE.planName} plan &middot;{" "}
          up to {FREE.activeRoomLimit} active rooms at a time{" "}
          &middot; up to {FREE.participantCap.toLocaleString("en-US")} people per room.{" "}
          {ACTIVE_ROOM_DEFINITION}
        </EmptyFine>}
      </Empty>
    </Screen>
  );
}
