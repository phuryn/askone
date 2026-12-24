import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PrivacyPage from "@/app/privacy/page";
import { MARKETPLACE_LISTINGS } from "@/lib/marketplace";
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

describe("audience room offer", () => {
  it("limits the counted offer to the ordinary browser room", () => {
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
  // Sign-up source totals (L64, 20261224100000): what is counted, and that nothing identifying sits beside it.
  expect(disclosure).toMatch(/new organization workspaces each day by the campaign tags, referring website and public page a visitor first arrived through/);
  expect(disclosure).toMatch(/no account, workspace or browser identifier kept beside those totals/);
  // Generic on purpose (Pawel, 2026-12-13): the page names no feature.
  expect(disclosure).not.toMatch(/footer|offer|Claude|ChatGPT/);
  const migration = readFileSync("supabase/migrations/20261213231000_audience_offer.sql", "utf8");
  const totals = migration.match(/create table public\.room_offer_daily_totals \(([\s\S]*?)  primary key/)?.[1];
  expect(totals?.trim().split("\n").map(line => line.trim().split(" ")[0])).toEqual(["day", "variant", "placement", "destination", "count"]);
  const room = readFileSync("src/components/screens/RoomPage.tsx", "utf8");
  expect(room).toContain('analytics.clarity?.("set", "offer", offer)');
  expect(html).toContain("24 December 2026");
});
