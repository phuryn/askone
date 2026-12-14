"use client";

import { Btn, LanderCta } from "@/components/kit";
import { usePublicSignedIn } from "@/components/kit/usePublicSignedIn";

export function PricingCta({ initialSignedIn }: { initialSignedIn: boolean }) {
  const signedIn = usePublicSignedIn(initialSignedIn);
  return <LanderCta>
    <Btn variant="primary" tap fullLoad href={signedIn ? "/rooms" : "/sign-up"}>
      {signedIn ? "Go to your rooms" : "Start free"}
    </Btn>
  </LanderCta>;
}
