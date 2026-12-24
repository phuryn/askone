"use client";

import { useEffect, useState, type ComponentProps } from "react";
import { readLandingSource, signupHref, type SignupSource } from "@/lib/signup-source";
import { Btn } from "./primitives";

// Each browser document starts afresh. Keep even the initial null result
// across public client navigations so a later campaign cannot take first place.
let firstSource: SignupSource | null | undefined;

export function capturePublicSignupSource() {
  if (firstSource === undefined) {
    const { search, pathname, hostname } = window.location;
    firstSource = readLandingSource(search, document.referrer, pathname, hostname);
  }
  return firstSource;
}

export function PublicSignupButton({ href, ...props }: ComponentProps<typeof Btn> & { href: string }) {
  const [source, setSource] = useState<SignupSource | null>(null);
  useEffect(() => { setSource(capturePublicSignupSource()); }, []);
  return <Btn {...props} href={signupHref(href, source)} />;
}
