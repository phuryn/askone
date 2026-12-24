"use client";

import { LanderCta } from "@/components/kit";
import { usePublicSignedIn } from "@/components/kit/usePublicSignedIn";
import { PublicSignupButton } from "@/components/kit/PublicSignupButton";

export function PricingCta({ initialSignedIn }: { initialSignedIn: boolean }) {
  const signedIn = usePublicSignedIn(initialSignedIn);
  return <LanderCta>
    <PublicSignupButton variant="primary" tap fullLoad href={signedIn ? "/rooms" : "/sign-up"}>
      {signedIn ? "Go to your rooms" : "Start free"}
    </PublicSignupButton>
  </LanderCta>;
}
