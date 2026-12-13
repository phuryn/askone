"use client";

import { useSyncExternalStore } from "react";

export function hasClerkClientCookie(cookies: string): boolean {
  return cookies.split(";").some(cookie => {
    const value = cookie.trim().match(/^__client_uat(?:_[^=\s;]+)?=(.*)$/)?.[1];
    return !!value && value !== "0";
  });
}

const subscribe = () => () => {};
const clientSnapshot = () => hasClerkClientCookie(document.cookie);
const serverSnapshot = () => false;

/** A hint for public links only. Member routes verify the session themselves. */
export function usePublicSignedIn(): boolean {
  return useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
}
