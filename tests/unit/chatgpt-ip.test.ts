import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { chatGptRanges, isChatGptAddress as realIsChatGpt, resetChatGptRanges } from "@/lib/chatgpt-ip";

describe("ChatGPT's published ranges", () => {
  it("skips malformed entries, enforces family and bounds and keeps valid neighbors", () => {
    const list = chatGptRanges({ prefixes: [
      null, { ipv4Prefix: 5 }, {}, { ipv4Prefix: "2001:db8::/32" }, { ipv6Prefix: "192.0.2.0/24" },
      ...["", "0", "7", "33", "8/8", " 8", "8.0", "1e1", "+9"].map(n => ({ ipv4Prefix: "198.51.100.3/" + n })),
      { ipv6Prefix: "2001:db8:1::/15" }, { ipv6Prefix: "2001:db8:1::/129" },
      { ipv4Prefix: "203.0.113.0/8" }, { ipv4Prefix: "127.0.0.1/32" },
      { ipv6Prefix: "2001:db8:2::1/128" },
    ] });
    for (const address of ["198.51.100.3", "192.0.2.1", "127.0.0.2"]) expect(list.check(address, "ipv4")).toBe(false);
    for (const address of ["2001:db8::1", "2001:db8:1::1", "2001:db8:2::2"]) expect(list.check(address, "ipv6")).toBe(false);
    for (const address of ["203.0.113.3", "127.0.0.1"]) expect(list.check(address, "ipv4")).toBe(true);
    expect(list.check("2001:db8:2::1", "ipv6")).toBe(true);
    const broad = chatGptRanges({ prefixes: [{ ipv6Prefix: "2001:db8::/16" }] });
    expect(broad.check("2001:db8::2", "ipv6")).toBe(true);
  });

  it("never treats an empty prefix length as a wildcard", () => {
    const list = chatGptRanges({ prefixes: [{ ipv4Prefix: "198.51.100.3/" }, { ipv4Prefix: "192.0.2.1/32" }] });
    expect(list.check("203.0.113.8", "ipv4")).toBe(false);
  });

  it("shares one bounded refresh, cools down and keeps the last usable list", async () => {
    resetChatGptRanges();
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const fetcher = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(Response.json({ prefixes: [{ ipv4Prefix: "192.0.2.1/32" }] }))
      .mockResolvedValueOnce(Response.json({ prefixes: [{ ipv4Prefix: "198.51.100.3/" }] }));
    const check = (now: number) => realIsChatGpt("192.0.2.1", now, fetcher);
    try {
      expect(await Promise.all([check(0), check(1), check(2)])).toEqual([false, false, false]);
      expect(await check(59_999)).toBe(false);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(fetcher.mock.calls[0][1]).toMatchObject({ redirect: "error", signal: expect.any(AbortSignal) });
      expect(timeout).toHaveBeenCalledWith(5000);
      expect(await check(60_000)).toBe(true);
      expect(await check(4_000_000)).toBe(true);
      expect(await check(4_000_001)).toBe(true);
      expect(fetcher).toHaveBeenCalledTimes(3);
    } finally { timeout.mockRestore(); resetChatGptRanges(); }
  });
  it("matches addresses inside the prefixes and nothing else", () => {
    const list = chatGptRanges({ creationTime: "x", prefixes: [{ ipv4Prefix: "192.0.2.192/28" }, { ipv6Prefix: "2001:db8::/32" }] });
    expect(list.check("192.0.2.200", "ipv4")).toBe(true);
    expect(list.check("192.0.2.208", "ipv4")).toBe(false);
    expect(list.check("2001:db8::1", "ipv6")).toBe(true);
  });
  it("fails closed with no list, and keeps the previous list through a failed refresh", async () => {
    resetChatGptRanges();
    const down = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
    expect(await realIsChatGpt("192.0.2.200", 0, down)).toBe(false);
    const up = (async () => new Response(JSON.stringify({ prefixes: [{ ipv4Prefix: "192.0.2.192/28" }] }))) as unknown as typeof fetch;
    expect(await realIsChatGpt("192.0.2.200", 60_000, up)).toBe(true);
    expect(await realIsChatGpt("192.0.2.200", 2 * 60 * 60 * 1000, down)).toBe(true);
    expect(await realIsChatGpt("203.0.113.8", 2 * 60 * 60 * 1000, down)).toBe(false);
  });
});
