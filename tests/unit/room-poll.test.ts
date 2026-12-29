import { afterEach, expect, it, vi } from "vitest";
import { fetchRoomFeed } from "@/components/screens/use-room-poll";
import { ROOM_FEED_READ_AT } from "@/lib/room-feed";

afterEach(() => vi.unstubAllGlobals());
it.each(["wall", "audience"] as const)("skips parsing stale %s bodies and accepts a newer one", async surface => {
  const json = vi.fn(async () => ({ room: { code: "ABC234" } }));
  const headers = new Headers();
  vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, json, headers }));
  const read = () => fetchRoomFeed("ABC234", new AbortController().signal, surface, 100);
  for (const stamp of ["invalid", "99", "100"]) {
    headers.set(ROOM_FEED_READ_AT, stamp);
    expect(await read()).toBeNull();
  }
  expect(json).not.toHaveBeenCalled();
  headers.set(ROOM_FEED_READ_AT, "101");
  expect(await read()).toMatchObject({ readAt: 101, feed: { room: { code: "ABC234" } } });
  expect(json).toHaveBeenCalledOnce();
});
