import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PrivacyPage from "@/app/privacy/page";
import { MARKETPLACE_LISTINGS } from "@/lib/marketplace";
import { drawRoomOffer } from "@/lib/room-offer-assignment";
import { roomOfferClickHref, roomOfferEligible, roomOfferHref } from "@/lib/room-offer";
import { GET } from "@/app/go/[offer]/route";

const mocks = vi.hoisted(() => ({ after: vi.fn(), rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: mocks.after }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/env", () => ({ env: () => ({ APP_URL: "https://askone.example" }) }));

const placements = ["footer", "closed", "survey"] as const;
function get(offer: string, headers?: HeadersInit) {
  // Neither the supplied origin nor the query controls the redirect target.
  return GET(new Request("https://incoming.example/go/anything?next=https://other.example", { headers }),
    { params: Promise.resolve({ offer }) });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.rpc.mockResolvedValue({ error: null });
});

describe("audience room offer assignment", () => {
  it("draws once from two equally likely buckets on each call", () => {
    const random = vi.fn<(upperBound: number) => number>().mockReturnValueOnce(0).mockReturnValueOnce(1);
    expect(drawRoomOffer(random)).toBe("today");
    expect(drawRoomOffer(random)).toBe("plugins");
    expect(random.mock.calls).toEqual([[2], [2]]);
  });

  it("keeps the assignment independent of the visitor cookie and its secret", () => {
    const source = readFileSync(new URL("../../src/lib/room-offer-assignment.ts", import.meta.url), "utf8");
    expect([...source.matchAll(/^import (?!type\b).*?"([^"]+)";/gm)].map(match => match[1]))
      .toEqual(["server-only", "node:crypto"]);
    expect(source).not.toMatch(/\b(?:cookies?|headers?|visitorSecret|PARTICIPANT_COOKIE_SECRET|process|createHmac)\b/i);
  });

  it("limits the experiment to the ordinary browser room", () => {
    const ordinary = { branded: false, demo: false, embed: false };
    expect(roomOfferEligible(ordinary)).toBe(true);
    for (const flag of ["branded", "demo", "embed"] as const) {
      expect(roomOfferEligible({ ...ordinary, [flag]: true })).toBe(false);
    }
  });
});

describe("/go redirect", () => {
  it.each(placements)("only connects the %s slot to its three allowlisted destinations", async placement => {
    for (const [destination, url, variant] of [
      ["askone", `https://askone.example${roomOfferHref(placement)}`, "today"],
      ["claude", MARKETPLACE_LISTINGS.claudePlugin.url, "plugins"],
      ["chatgpt", MARKETPLACE_LISTINGS.chatgpt.url, "plugins"],
    ] as const) {
      const path = roomOfferClickHref(placement, destination);
      const response = await get(path.slice("/go/".length), { cookie: "askone_visitor=secret" });
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(url);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(mocks.rpc).not.toHaveBeenCalled();
      await mocks.after.mock.lastCall![0]();
      expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("count_room_offer", {
        p_variant: variant, p_placement: placement, p_destination: destination,
      });
      mocks.rpc.mockClear();
    }
  });

  it.each(["https://other.example", "//other.example", "constructor", "footer-other", "wall-claude", "footer-claude?next=https://other.example"])(
    "rejects %s without scheduling a database write", async slug => {
      const response = await get(slug);
      expect(response.status).toBe(404);
      expect(response.headers.get("location")).toBeNull();
      expect(mocks.after).not.toHaveBeenCalled();
    },
  );

  it("keeps the redirect usable when prefetched or when the counter fails", async () => {
    for (const [name, value] of [["Sec-Purpose", "prefetch;prerender"], ["Purpose", "prefetch"], ["Sec-Fetch-Mode", "cors"]]) {
      expect((await get("footer-claude", { [name]: value })).status).toBe(302);
    }
    expect(mocks.after).not.toHaveBeenCalled();
    mocks.rpc.mockRejectedValueOnce(new Error("database down"));
    const redirect = await get("footer-claude", { "Sec-Fetch-Mode": "navigate" });
    expect(redirect.headers.get("location")).toBe(MARKETPLACE_LISTINGS.claudePlugin.url);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await expect(mocks.after.mock.lastCall![0]()).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledExactlyOnceWith("Room offer click count failed.");
    } finally { warn.mockRestore(); }
  });
});

it("explains how following connects an optional account to activity even after cookie loss", () => {
  const policy = renderToStaticMarkup(createElement(PrivacyPage)).replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
  expect(policy).toContain("With your consent we store your Clerk user ID");
  expect(policy).toContain("no copy of your address or profile with the follow");
  expect(policy).toContain("askone_follow");
  expect(policy).toContain("Stop following in this room");
  expect(policy).toContain("even after you clear the cookie");
  expect(policy).not.toContain("there is nothing linking those rows to you");
});

it("discloses variant copy and aggregate clicks in the participant policy", () => {
  const html = renderToStaticMarkup(createElement(PrivacyPage));
  const disclosure = /<p data-click-counts="true">([\s\S]*?)<\/p>/.exec(html)?.[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
  expect(disclosure).toMatch(/count how often some pages, buttons and links are used/);
  expect(disclosure).toMatch(/different visitors different versions of a page/);
  expect(disclosure).toMatch(/daily totals that identify no one/);
  // Generic on purpose (Pawel, 2026-12-13): the page names no feature.
  expect(disclosure).not.toMatch(/footer|offer|Claude|ChatGPT/);
  const migration = readFileSync("supabase/migrations/20261213231000_audience_offer.sql", "utf8");
  const totals = migration.match(/create table public\.room_offer_daily_totals \(([\s\S]*?)  primary key/)?.[1];
  expect(totals?.trim().split("\n").map(line => line.trim().split(" ")[0])).toEqual(["day", "variant", "placement", "destination", "count"]);
  const room = readFileSync("src/components/screens/RoomPage.tsx", "utf8");
  expect(room).toContain('analytics.clarity?.("set", "offer", offer)');
  expect(html).toContain("18 December 2026");
});
