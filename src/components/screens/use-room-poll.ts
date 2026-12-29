"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import { useRouter } from "next/navigation";
import { actionsInFlight } from "@/lib/action-call";
import { ROOM_FEED_READ_AT, type FeedRead, type SharedRoomFeed } from "@/lib/room-feed";
import { roomFeedPath, type RoomFeedSurface } from "@/lib/room-feed-path";

const POLL_MS = 5_000;

export async function fetchRoomFeed(code: string, signal: AbortSignal, surface: RoomFeedSurface, currentReadAt: number): Promise<FeedRead | "missing" | null> {
  // Default HTTP caching sends the browser's validator and lets it combine a
  // 304 with its stored representation. Omit cookies even on this same origin.
  const response = await fetch(roomFeedPath(code, surface), { credentials: "omit", signal });
  if (response.status === 404) return "missing";
  if (!response.ok) return null;
  const stamp = response.headers.get(ROOM_FEED_READ_AT);
  const readAt = Number(stamp);
  if (!stamp || !Number.isFinite(readAt) || readAt <= currentReadAt) return null;
  const feed: SharedRoomFeed = await response.json();
  // Age advances the countdown for a shared CDN hit. Keep the original
  // database stamp for ordering snapshots against private action receipts.
  const age = Number(response.headers.get("age"));
  const ageMs = Number.isFinite(age) && age > 0 ? age * 1000 : 0;
  return feed.room.code === code ? { readAt, feed, ...(ageMs && feed.timer ? { ageMs } : {}) } : null;
}

/** Confirm a feed 404 through the page loader once per missing-room episode. */
export function useRefreshMissingRoom(code: string) {
  const router = useRouter();
  const refreshed = useRef<string | null>(null);
  return (read: FeedRead | "missing") => {
    if (read !== "missing") {
      refreshed.current = null;
      return;
    }
    if (refreshed.current === code) return;
    refreshed.current = code;
    router.refresh();
  };
}

export function useRoomPoll(key: string, enabled: boolean, paused: boolean, tick: (signal: AbortSignal) => Promise<void>, intervalMs = POLL_MS) {
  const poll = useEffectEvent(async (signal: AbortSignal) => {
    if (paused || actionsInFlight() || document.visibilityState !== "visible") return;
    await tick(signal);
  });
  useEffect(() => {
    if (!enabled) return;
    const lifetime = new AbortController();
    let running = false;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      if (running) return;
      running = true;
      try { await poll(lifetime.signal); }
      catch { /* Leave the last view mounted and retry on the next tick. */ }
      finally { running = false; }
    }
    function schedule(delay: number) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        schedule(intervalMs);
        void check();
      }, delay);
    }
    function onVisibilityChange() {
      if (document.visibilityState !== "visible") return;
      if (intervalMs === POLL_MS) {
        schedule(intervalMs);
        void check();
      }
    }
    // Spread first polls from a room full of phones that opened together.
    schedule(intervalMs * Math.random());
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      lifetime.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [key, enabled, intervalMs]);
}
