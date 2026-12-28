"use client";

import { useState } from "react";
import type { JoinCode } from "@/lib/qr";
import type { ProjectorView } from "@/lib/rooms";
import { wallFromFeed, type FeedRead } from "@/lib/room-feed";
import { ProjectorScreen } from "./ProjectorScreen";
import { LiveRoomBrand } from "./LiveRoomBrand";
import { fetchRoomFeed, useRefreshMissingRoom, useRoomPoll } from "./use-room-poll";
import { useWallSessionRefresh } from "./use-wall-session-refresh";

export function LiveProjector({ initial, readAt, code, compact, nonce }: {
  initial: ProjectorView; readAt: number; code: JoinCode; compact?: boolean; nonce?: string;
}) {
  const [polled, setPolled] = useState<FeedRead>();
  const roomCode = initial.room.code;
  const refreshMissingRoom = useRefreshMissingRoom(roomCode);
  const newer = polled?.feed.room.code === roomCode && polled.readAt > readAt ? polled : null;
  const view = newer ? wallFromFeed(newer.feed, newer.readAt) : initial;
  useWallSessionRefresh(view.room.nextAutoOpenAt, newer?.readAt ?? readAt);
  useRoomPoll(roomCode, true, false, async signal => {
    const next = await fetchRoomFeed(roomCode, signal, "wall");
    if (!next || signal.aborted) return;
    refreshMissingRoom(next);
    if (next !== "missing" && next.readAt > (newer?.readAt ?? readAt)) setPolled(next);
  });
  return <>
    <LiveRoomBrand brand={view.room.brand} nonce={nonce} wall />
    <ProjectorScreen {...view} code={code} compact={compact} />
  </>;
}
