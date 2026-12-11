import { describe, expect, it, vi } from "vitest";

/* The logo limits are mocked with deliberately odd values, as the plan module
 * is in `docs-open-a-room.test.ts`: a guide that typed "256 KB" by hand would
 * pass against the real limits and fail here. */
vi.mock("@/lib/logo-image", () => ({ MAX_LOGO_BYTES: 333 * 1024, MAX_LOGO_SIDE: 777 }));

import BrandingGuidePage from "@/app/docs/branding/page";
import { PERMISSIONS_BY_ROLE } from "@/lib/authz";
import { BRAND_SCHEMES } from "@/lib/brand-scale";
import { BRAND_OPTIONS, showBrandBanner } from "@/lib/branding";
import { MAX_LOGO_BYTES, MAX_LOGO_SIDE } from "@/lib/logo-image";
import { bolded, links, markup, newestDefining, normalise, source, text } from "./support/docs";

/* `/docs/branding`. What a plan does with a saved choice is the claim with a
 * cost if wrong (a host told their rooms are branded when they are not), so
 * each of those sentences is held to the Branding page's own copy and to the
 * SQL that stamps rooms, not to a literal of its own. */

const html = markup(BrandingGuidePage);
const guide = text(html);
/** The guide as sentences: `text` leaves a space where a closing tag met punctuation. */
const prose = guide.replace(/ ([,.:;])/g, "$1");

const BRANDING = source("src/components/screens/Branding.tsx");
const BANNER = source("src/components/screens/BrandBanner.tsx");
const LOGO = source("src/components/screens/WorkspaceLogo.tsx");
const SWITCHER = source("src/components/screens/WorkspaceOrganizationSwitcher.tsx");

const QUOTED: ReadonlyArray<readonly [string, string]> = [
  ["Rooms", source("src/components/screens/HostRooms.tsx")],
  ["New room", source("src/components/screens/OpenRoomForm.tsx")],
  ["Branding", SWITCHER],
  ["Try your branding", BANNER],
  ["Not now", BANNER],
  ["Colours", BRANDING],
  ["Hex colour", BRANDING],
  ["Colour picker", BRANDING],
  ["Audience preview", BRANDING],
  ["Logo", BRANDING],
  ["Upload", LOGO],
  ["Replace", LOGO],
  ["Remove", LOGO],
  ["Save", BRANDING],
  ["Keep this choice", BRANDING],
  ["Upgrade to apply", BRANDING],
];
/** Clerk renders it, from its CDN, so it is not in this tree to pin (`AGENTS.md § 1.5`). */
const VENDOR = ["Manage"];
const SCHEME_NAMES = BRAND_SCHEMES.map(scheme => BRAND_OPTIONS[scheme].name);

/** The newest migration that defines `save_workspace_brand`: the one deployed last wins. */
const SAVE_SQL = newestDefining(/function public\.save_workspace_brand\(/);

describe("the branding guide quotes what the product renders", () => {
  it.each(QUOTED)("still renders %j", (quoted, file) => {
    expect(guide).toContain(quoted);
    expect(normalise(file)).toContain(quoted);
  });

  it("lists every colour scheme the Branding page offers, with its own description", () => {
    for (const scheme of BRAND_SCHEMES) {
      expect(prose).toContain(`${BRAND_OPTIONS[scheme].name}: ${normalise(BRAND_OPTIONS[scheme].description)}`);
    }
  });

  it("pins every bold phrase", () => {
    const pinned = new Set([...QUOTED.map(([quoted]) => quoted), ...VENDOR, ...SCHEME_NAMES]);
    expect(bolded(html).filter(phrase => !pinned.has(phrase))).toEqual([]);
  });
});

describe("the branding guide states the enforced facts", () => {
  it("gives Branding to administrators only, as the page and the menu gate it", () => {
    expect(source("src/app/rooms/branding/page.tsx")).toContain("if (!current.view.canManage) notFound();");
    expect(SWITCHER).toMatch(/\{canManage && <OrganizationSwitcher\.OrganizationProfileLink\s+label="Branding"/);
    const roles = Object.entries(PERMISSIONS_BY_ROLE).filter(([, permissions]) => (permissions as readonly string[]).includes("room:manage"));
    expect(roles.map(([role]) => role)).toEqual(["admin"]);
    expect(prose).toContain("Only administrators can open it.");
  });

  it("names the Branding button Rooms shows administrators beside New room", () => {
    const rooms = normalise(source("src/components/screens/HostRooms.tsx"));
    expect(rooms).toContain("<NewRoom canManage={canManage}");
    expect(rooms).toContain('actions={canManage ? <Btn variant="ghost" tap href="/rooms/branding">Branding</Btn> : undefined}');
    expect(prose).toContain("On the Rooms page, select Branding beside New room, or open the organization switcher");
  });

  it("offers the Rooms banner only on Free, until a choice is kept or it is dismissed", () => {
    expect(showBrandBanner(true, false, null, null)).toBe(true);
    expect(showBrandBanner(true, true, null, null)).toBe(false);
    expect(showBrandBanner(true, false, "2026-12-08", null)).toBe(false);
    expect(showBrandBanner(true, false, null, "2026-12-08")).toBe(false);
    expect(showBrandBanner(false, false, null, null)).toBe(false);
    expect(prose).toContain("On Free, the Rooms page also offers Try your branding until you keep a choice or choose Not now.");
  });

  it("states the logo limits the upload enforces, from the module that enforces them", () => {
    expect([MAX_LOGO_BYTES, MAX_LOGO_SIDE]).toEqual([333 * 1024, 777]);
    expect(guide).toContain("PNG, JPEG or WebP of up to 333 KB and 777 pixels on its longest side");
    const limits = source("src/lib/logo-image.ts");
    expect(limits).toMatch(/export const MAX_LOGO_BYTES = /);
    expect(limits).toMatch(/export const MAX_LOGO_SIDE = /);
    expect(source("src/components/screens/WorkspaceLogo.tsx")).toContain('accept="image/png,image/jpeg,image/webp"');
  });

  it("says Premium Save stamps every room and Free Keep clears only open and upcoming ones, as the SQL does", () => {
    expect(SAVE_SQL).toContain("(p_branding or status in ('open','prepared') or code=p_demo_code)");
    expect(prose).toContain("Save applies your choice at once to every room your organization has, open, upcoming and closed.");
    expect(prose).toContain("keep your branding until each is next opened, or until you keep a new choice.");
    // A stamped room reads the workspace's current choice and logo, so what a
    // Free workspace keeps or uploads reaches its closed branded rooms (review gk-r1 #3).
    const snapshot = newestDefining("'logoKey',case when r.branding_enabled");
    expect(snapshot).toContain("'brand',case when r.branding_enabled then (select jsonb_build_object('scheme',b.scheme,'color',b.color)");
    expect(snapshot).toContain("'logoKey',case when r.branding_enabled then (select key from public.workspace_logos where workspace_id=r.workspace_id)");
    expect(prose).toContain("Closed rooms keep your branding, and show your colours as they are now: a choice you keep on Free reaches them.");
    // Keeping a choice on Free clears open and upcoming stamps and keeps closed
    // ones, which read the current choice: On Free says so too (review gk-r3 #3).
    expect(prose).toContain("stores it without applying it: your pages and your open and upcoming rooms keep AskOne's look. If you had Premium before, closed rooms that carried your branding take the choice you keep (below).");
    // The logo is read for every stamped room, whatever its state (review gk-r2 #3).
    expect(prose).toContain("A logo you upload or remove on Free reaches every room that still shows your branding, open ones included.");
    expect(BRANDING).toContain("keep your branding until each is next opened, or until you keep a choice below.");
  });

  it("names the surfaces and the offers as the page and the room render them", () => {
    expect(BRANDING).toContain("on phones, on the wall, and in the Zoom and Google Meet audience panels");
    expect(prose).toContain("on their phones, on the wall, and in the Zoom and Google Meet audience panels");
    expect(source("src/components/screens/RoomPage.tsx")).toContain("const showPromotions = !room.branded && !demo;");
    expect(prose).toContain("your rooms no longer show AskOne's own offers to them");
  });

  it("describes the preview and the Free path in the page's own terms", () => {
    const preview = source("src/components/screens/BrandPreview.tsx");
    for (const surface of ["Light phone", "Dark phone", "Wall"]) expect(preview).toContain(`"${surface}"`);
    expect(prose).toContain("on a light phone, a dark phone and the wall");
    expect(BRANDING).toContain("Participants keep their own light or dark choice. The wall is always dark.");
    expect(normalise(BRANDING)).toContain("After you upgrade, your organization pages and rooms you open use your saved choice.");
    expect(prose).toContain("After you upgrade, your organization's pages and the rooms you open from then on use the choice you kept.");
  });

  it("links Pricing", () => {
    expect(links(html)).toContain("/pricing");
  });
});
