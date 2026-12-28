import { ACTIVE_ROOM_DEFINITION } from "@/lib/room-schedule";
import type { Metadata } from "next";
import { SignIn } from "@clerk/nextjs";
import { Empty, EmptyBody, EmptyFine, EmptyTitle, Screen } from "@/components/kit";
import { FREE } from "@/lib/plan";
import { isFollowReturn, leanCoffeeReturn } from "@/lib/embed-policy";
import { followAuthSubtitle } from "@/lib/room-copy";

/** Clerk's own sign-in, wearing the design (`src/lib/clerk-appearance.ts`).
 *  Joining needs no account. An asker can separately choose to follow.
 *
 *  `noindex` because the pages that should answer a search for this product are
 *  the ones that describe it. An indexed sign-in form competes with them for
 *  the brand query and tells a stranger nothing. */
export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to open a room and run its Q&A.",
  robots: { index: false, follow: true },
};
export default async function SignInPage({ searchParams }: { searchParams: Promise<{ redirect_url?: string }> }) {
  const target = (await searchParams).redirect_url;
  const keeping = target === "/keep";
  const following = isFollowReturn(target);
  const preset = leanCoffeeReturn(target);
  return (
    <Screen>
      <Empty center middle>
        <EmptyTitle>{following ? "Sign in to follow your questions." : keeping ? "Sign in to keep your rooms." : "Sign in to run a room."}</EmptyTitle>
        <EmptyBody>
          {following ? followAuthSubtitle("signing in")
            : keeping ? "After signing in, choose your organization and confirm to keep your rooms."
            : <>Hosting needs an account. Joining one never does — your audience opens the link on a phone and starts asking.</>}
        </EmptyBody>
        <SignIn {...(following ? { signUpUrl: "/sign-up?redirect_url=%2Ffollow", forceRedirectUrl: "/follow", signUpForceRedirectUrl: "/follow" }
          : preset ? {
              signUpUrl: `/sign-up?redirect_url=${encodeURIComponent(preset)}`,
              forceRedirectUrl: preset, signUpForceRedirectUrl: preset,
            }
            : keeping ? { forceRedirectUrl: "/keep", signUpForceRedirectUrl: "/keep" } : {})} />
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
