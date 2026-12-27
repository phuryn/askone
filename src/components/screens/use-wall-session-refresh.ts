"use client";

import { useEffect, useEffectEvent } from "react";

export function openingChanged(current?: string | null, next?: string | null) {
  return (current ? Date.parse(current) : null) !== (next ? Date.parse(next) : null);
}

// A page read at or after the instant already attempted to open. Pace
// retries even across a full wall reload, using the server's clock.
export function openingDelay(startsAt: string, readAt: number) {
  const remaining = Date.parse(startsAt) - readAt;
  return (remaining > 0 ? remaining + 300 : 30_000) + Math.random() * 500;
}

/** Wall polling is read-only. The ordinary page visit opens a due room. */
export function useWallSessionRefresh(startsAt: string | null | undefined, readAt?: number) {
  // A new poll timestamp must not postpone an outstanding retry.
  const lastRead = useEffectEvent(() => readAt ?? Date.now());
  useEffect(() => {
    if (!startsAt) return;
    const due = Date.now() + openingDelay(startsAt, lastRead());
    let timer: ReturnType<typeof setTimeout>;
    function check() {
      const delay = due - Date.now();
      if (delay <= 0) window.location.reload();
      else timer = setTimeout(check, Math.min(delay, 2_147_483_647));
    }
    check();
    return () => clearTimeout(timer);
  }, [startsAt]);
}
