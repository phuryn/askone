import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
// Rendering a whole public page renders its header, whose theme switch reads the router.
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ refresh: () => {} }) }));
vi.mock("server-only",()=>({}));
vi.mock("@clerk/nextjs",()=>({PricingTable:()=>null}));
const mocks=vi.hoisted(()=>({rpc:vi.fn(),cookie:vi.fn()}));
vi.mock("@/lib/db",()=>({db:()=>({rpc:mocks.rpc})}));
vi.mock("@/lib/visitor",()=>({visitorTokenHash:mocks.cookie}));
vi.mock("@/lib/session",()=>({currentCaller:vi.fn(),currentEntitlements:vi.fn()}));
vi.mock("@/lib/request",()=>({requestOrigin:()=>"https://preview.askone.test"}));
vi.mock("@/lib/public-signed-in-request", () => ({ readPublicSignedIn: async () => false }));
import { Landing } from "@/components/screens/Landing";
import { ProductShot } from "@/components/screens/ProductShot";
import { demoRoomCode } from "@/lib/demo-config";
import { joinCodePicture } from "@/lib/qr-picture";
import { SAMPLE_ROOM } from "@/lib/shot-samples";
import { projectorView } from "@/lib/rooms";
import Home from "@/app/page";

it("returns from the fresh demo check before any room row lock and rechecks once locked", () => {
  const migrations = new URL("../../supabase/migrations/", import.meta.url);
  const reset = readdirSync(migrations).filter(file => file.endsWith(".sql")).sort().reverse()
    .map(file => readFileSync(new URL(file, migrations), "utf8"))
    .map(sql => sql.match(/create or replace function public\.reset_demo_room\([\s\S]+?end; \$\$;/i)?.[0])
    .find(Boolean);
  const fresh = /if last_reset > clock_timestamp\(\)-interval '6 hours' then return false; end if;/g;
  expect(reset).toBeDefined();
  const lock = reset!.indexOf("for update");
  expect(lock).toBeGreaterThan(-1);
  expect(reset!.slice(0, lock).match(fresh)).toHaveLength(1);
  expect(reset!.slice(lock).match(fresh)).toHaveLength(1);
});
afterEach(()=>{vi.unstubAllEnvs();vi.clearAllMocks();});
function expectJoinPicture(html: string, code: string, url: string) {
  expect(html).toContain(`class="shot__join-code">${code}</span>`);
  expect(html).toContain(`aria-label="QR code for ${url}"`);
  expect(html).toContain(`d="${joinCodePicture(url).path}"`);
  expect(html).toContain('inert=""');
  expect(html).not.toMatch(/<a\b|<button\b/);
}
it.each([undefined, "DEMO23", "RELDEM"])("makes the first step match the hero's demo configuration (%s)", async demoCode => {
  vi.stubEnv("APP_URL", "https://public.askone.test");
  vi.stubEnv("DEMO_ROOM_CODE", demoCode ?? "");
  const landing = (await Home()).props.children.find((child: { type: unknown }) => child.type === Landing);
  const html = renderToStaticMarkup(landing);
  const hero = html.match(/<section class="lander__hero">([\s\S]*?)<\/section>/)?.[1] ?? "";
  const buttons = [...hero.matchAll(/<a\s+([^>]+)>([^<]+)<\/a>/g)].map(([, attrs, label]) => ({
    href: attrs.match(/href="([^"]+)"/)?.[1], label, primary: attrs.includes("btn--primary"),
  }));
  expect(buttons).toEqual([
    { href: "/sign-up", label: "Open your first room", primary: true },
    demoCode
      ? { href: `/r/${demoCode}`, label: "Try the demo room", primary: false }
      : { href: "/pricing", label: "See pricing", primary: false },
  ]);
  expect(hero.includes("resets every few hours")).toBe(Boolean(demoCode));
  if (!demoCode) expect(html).not.toContain('href="/r/');
  const firstStep = html.match(/id="how-it-works"[^>]*>[\s\S]*?<figure\b([\s\S]*?)<\/figure>/)?.[1] ?? "";
  const sampleUrl = `https://public.askone.test/r/${SAMPLE_ROOM.code}`;
  expectJoinPicture(firstStep, demoCode ?? SAMPLE_ROOM.code, demoCode ? `https://preview.askone.test${buttons[1].href}` : sampleUrl);
  // The same scene on a product page or in a guide retains the sample even with a demo configured.
  expectJoinPicture(renderToStaticMarkup(createElement(ProductShot, { scene: "join-wall" })), SAMPLE_ROOM.code, sampleUrl);
});
it("validates optional configuration",()=>{
  vi.stubEnv("DEMO_ROOM_CODE","");expect(demoRoomCode()).toBeUndefined();
  vi.stubEnv("DEMO_ROOM_CODE","DEMO23");expect(demoRoomCode()).toBe("DEMO23");
  vi.stubEnv("DEMO_ROOM_CODE","/r/DEMO23");expect(()=>demoRoomCode()).toThrow();
});
it("passes only server configuration to the reset alongside the snapshot, with no wall cookie",async()=>{
  vi.stubEnv("DEMO_ROOM_CODE","DEMO23");mocks.rpc.mockResolvedValue({data:null,error:null});
  await projectorView("OTHER2");expect(mocks.rpc.mock.calls.map(([name])=>name)).toEqual(["public_room_snapshot"]);
  mocks.rpc.mockClear();await projectorView("DEMO23");
  expect(mocks.rpc.mock.calls.map(([name])=>name)).toEqual(["reset_demo_room","public_room_snapshot"]);
  expect(mocks.rpc).toHaveBeenNthCalledWith(1,"reset_demo_room",{p_code:"DEMO23",p_demo_code:"DEMO23"});
  expect(mocks.cookie).not.toHaveBeenCalled();
});
