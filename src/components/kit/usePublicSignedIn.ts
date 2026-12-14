"use client";

import { useSyncExternalStore } from "react";
import { hasClerkClientCookie } from "@/lib/public-signed-in";

const subscribe = () => () => {};
const clientSnapshot = () => hasClerkClientCookie(document.cookie);

/** A hint for public links only. Member routes verify the session themselves. */
export function usePublicSignedIn(initialSignedIn: boolean): boolean {
  return useSyncExternalStore(subscribe, clientSnapshot, () => initialSignedIn);
}
