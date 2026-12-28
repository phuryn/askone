import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { usePathname } from "next/navigation";
import { describe, expect, it, vi } from "vitest";
import { publicFooterGroups } from "@/components/kit/public-navigation";
import { SiteNav } from "@/components/screens/SiteNav";
import { demoRoomCode } from "@/lib/demo-config";
import { hasClerkClientCookie } from "@/lib/public-signed-in";

vi.mock("next/navigation", () => ({ usePathname: vi.fn(), useRouter: vi.fn() }));
vi.mock("@/lib/demo-config", () => ({ demoRoomCode: vi.fn() }));

const LOGO_MENU = /<div[^>]*class="[^"]*overlay--logo"[^>]*>([\s\S]*?)<\/div>/g;
const PANELS = /<div[^>]*id="public-nav-(product|works-with)"[^>]*>([\s\S]*?)<\/div>/g;
const SHEET = /<dialog\b[^>]*id="public-nav-sheet"[^>]*>/;
const LAMP = /<span class="lamp[^"]*"><\/span>/g;

function full(path = "/", demoCode?: string, initialSignedIn = false) {
  vi.mocked(usePathname).mockReturnValue(path);
  vi.mocked(demoRoomCode).mockReturnValue(demoCode);
  return renderToStaticMarkup(createElement(SiteNav, { initialSignedIn }));
}

function parts(markup: string) {
  const [barWithPanels, sheet] = markup.replace(LOGO_MENU, "").replace(LAMP, "").split(SHEET);
  return { bar: barWithPanels.replace(PANELS, ""), sheet, panels: [...barWithPanels.matchAll(PANELS)].map(([, , panel]) => panel) };
}

const hrefs = (markup: string) => [...markup.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map(([, href]) => href);
const order = (markup: string) => [...markup.matchAll(/(?:<a\b[^>]*>|<button\b[^>]*popovertarget="public-nav-(?:product|works-with)"[^>]*>)([^<]+)/gi)].map(([, label]) => label);

describe("SiteNav", () => {
  it("server-renders the public bar and sheet with signed-out account links", () => {
    const { bar, sheet } = parts(full());
    expect(order(bar)).toEqual(["AskOne", "Product", "Works with", "Pricing", "Guides", "Sign in", "Start free"]);
    const account = ["/sign-in", "/sign-up"];
    expect(hrefs(bar)).toEqual(["/", "/pricing", "/docs", ...account]);
    expect(hrefs(sheet).slice(-account.length)).toEqual(account);
    expect(bar.indexOf('theme-switch"')).toBeGreaterThan(bar.indexOf(">Guides</a>"));
    expect(bar.indexOf('theme-switch"')).toBeLessThan(bar.indexOf(`href="${account[0]}"`, bar.indexOf(">Guides</a>")));
    expect(sheet.indexOf('theme-switch"')).toBeGreaterThan(sheet.indexOf(">Guides</a>"));
    expect(sheet.indexOf('theme-switch"')).toBeLessThan(sheet.indexOf(`href="${account[0]}"`, sheet.indexOf(">Guides</a>")));
    expect(sheet).toContain('class="mono-action mono-action--row theme-switch"');
  });

  it("server-renders Your rooms in the public bar and sheet with a signed-in hint", () => {
    const { bar, sheet } = parts(full("/", undefined, true));
    expect(order(bar)).toEqual(["AskOne", "Product", "Works with", "Pricing", "Guides", "Your rooms"]);
    for (const section of [bar, sheet]) {
      expect(section).toMatch(/<a\b[^>]*href="\/rooms"[^>]*>Your rooms<\/a>/);
      expect(hrefs(section)).not.toContain("/sign-in");
      expect(hrefs(section)).not.toContain("/sign-up");
    }
  });

  // The dot is the logo's, so it is inside the way home: a tap on it goes home too (review gk-r2 #4).
  it("puts the logo's dot inside the home link", () => {
    expect(full()).toMatch(/<a[^>]*href="\/"[^>]*><span class="lamp"><\/span>AskOne<\/a>/);
  });

  it("carries the logo's menu, closed, with the three logo files", () => {
    const [, menu] = [...full().matchAll(LOGO_MENU)][0];
    expect(menu).toContain("Copy logo as SVG</button>");
    expect([...menu.matchAll(/<a[^>]*href="([^"]*)"[^>]*download="([^"]*)"/g)].map(([, href, file]) => [href, file])).toEqual([
      ["/brand/askone-logo.svg", "askone-logo.svg"],
      ["/brand/askone-logo-dark.svg", "askone-logo-dark.svg"],
      ["/brand/askone-brand-kit.zip", "askone-brand-kit.zip"],
    ]);
  });

  it("gives Menu a native dialog with a focus target and two flat lists", () => {
    const markup = full();
    const { bar, sheet } = parts(markup);
    expect(bar).toMatch(/<button\b(?=[^>]*aria-label="Menu")(?=[^>]*aria-haspopup="dialog")(?=[^>]*aria-controls="public-nav-sheet")[^>]*>/);
    expect(markup.match(SHEET)?.[0]).toContain('aria-label="Site menu"');
    expect(sheet).toMatch(/<button\b(?=[^>]*aria-label="Close menu")(?=[^>]*data-overlay-autofocus="")[^>]*>/);
    expect([...sheet.matchAll(/<h2\b[^>]*>([^<]+)<\/h2>/g)].map(([, heading]) => heading)).toEqual(["Product", "Works with"]);
    expect(sheet).not.toMatch(/<(details|summary)\b/);
  });

  it.each(["/pricing", "/docs", "/live-qa", "/lean-coffee", "/join", "/claude", "/mcp"])("marks %s in its desktop and phone menu", path => {
    const markup = full(path);
    const markedLinks = [...markup.matchAll(/<a\b[^>]*aria-current="page"[^>]*>/g)].map(([anchor]) => hrefs(anchor)[0]);
    expect(markedLinks).toEqual([path, path]);
  });

  it("names Claude and MCP and API separately in both Works with menus", () => {
    const { panels, sheet } = parts(full());
    expect(panels).toHaveLength(2);
    expect(panels[1]).toMatch(/href="\/claude"[^>]*><span class="site-nav__name">Claude<\/span>/);
    expect(panels[1]).toMatch(/href="\/mcp"[^>]*><span class="site-nav__name">MCP and API<\/span>/);
    expect(sheet).toMatch(/href="\/claude"[^>]*>Claude</);
    expect(sheet).toMatch(/href="\/mcp"[^>]*>MCP and API</);
  });

  it.each([undefined, "ABC123"])("shares all editorial destinations and their order with the footer (demo: %s)", demoCode => {
    const markup = full("/", demoCode);
    const { bar, panels, sheet } = parts(markup);
    const [product, integrations, resources] = publicFooterGroups(demoCode);
    const expected = [product.links.filter(({ href }) => href !== "/pricing"), integrations.links];
    expect(hrefs(panels[0]).at(-1)).toBe("/join");
    expect(panels[0]).toContain("Have a code from a session? Enter it here.");
    expect(sheet).toMatch(/href="\/join"[^>]*>Join with a code</);
    expect(panels.map(hrefs)).toEqual(expected.map(group => group.map(({ href }) => href)));
    expect(panels.map(panel => [...panel.matchAll(/class="site-nav__description"[^>]*>([^<]+)</g)].length)).toEqual(expected.map(group => group.length));
    expect(hrefs(sheet).slice(1, -2)).toEqual([...expected.flatMap(group => group.map(({ href }) => href)), "/pricing", "/docs"]);
    const footer = [...product.links, ...integrations.links, ...resources.links].map(({ href }) => href);
    expect([...panels.flatMap(hrefs), ...hrefs(bar).slice(1, -2)].every(href => footer.includes(href))).toBe(true);
    expect(hrefs(markup).filter(href => href.includes("#"))).toEqual([]);
  });

  // Owner, 2026-11-08: "Pricing and Sign in at the top of the landing page
  // should be links." As ghost buttons they put two boxes beside the primary,
  // and at the small size they were 35px tall at 390.
  const classOf = (markup: string, text: string) => markup.match(new RegExp(`<a[^>]*class="([^"]*)"[^>]*>${text}<`))?.[1];
  it("draws one boxed control, the primary, and the rest as text links", () => {
    const { bar: markup } = parts(full());
    expect(classOf(markup, "Pricing")).toBe("lander__link");
    expect(classOf(markup, "Sign in")).toBe("lander__link");
    const boxed = [...markup.matchAll(/class="(btn[^"]*)"/g)].map(([, cls]) => cls);
    expect(boxed).toHaveLength(1);
    expect(boxed[0]).toContain("btn--primary");
  });

  it("gives the bar's text link a 44px target and no box, in tokens", () => {
    const rule = readFileSync("design/kit.css", "utf8").match(/\.lander__link \{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toContain("min-height: var(--tap)");
    expect(rule).toContain("color: var(--text)");
    expect(rule).not.toMatch(/box-shadow|border:|background/);
  });
});

describe("Clerk's public navigation cookie hint", () => {
  it.each(["__client_uat=123", "theme=dark; __client_uat_test=123", "__client_uat=0; __client_uat_test=123"])(
    "shows the member link for %s", cookies => expect(hasClerkClientCookie(cookies)).toBe(true),
  );
  it.each(["", "__client_uat=", "__client_uat=0", "__client_uat_test=0", "__client_uat_test=", "other=__client_uat=123",
    "__client_uatfake=123", "__client_uat_=123", "__session=123"])(
    "shows the signed-out links for %s", cookies => expect(hasClerkClientCookie(cookies)).toBe(false),
  );
});

describe("PublicLayout owns the frame of the reading pages", () => {
  // L12 review 1: /docs/zoom and /docs/chatgpt kept their own Screen under the
  // layout's, so the Zoom listing's guide showed two footers and two
  // full-height screens. The layout provides Screen (and its footer) once.
  const pages = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? pages(join(dir, entry.name)) : entry.name === "page.tsx" ? [join(dir, entry.name)] : []);
  // Until 2026-10-07 the `\b` below was a literal backspace byte, written
  // through a shell into the file, so the pattern could match nothing and every
  // case passed whatever a page rendered (`AGENTS.md § 1.6`, the generator
  // rule). The probe proves the pattern finds the Screen it is looking for.
  const SCREEN = /<Screen\b/;
  it("finds the layout's own Screen, so the absences below are not vacuous", () => {
    expect(readFileSync("src/components/screens/PublicLayout.tsx", "utf8")).toMatch(SCREEN);
  });
  it.each(["src/app/docs", "src/app/privacy", "src/app/terms", "src/app/support", "src/app/join"].flatMap(pages))("%s renders no Screen of its own", file => {
    expect(readFileSync(file, "utf8")).not.toMatch(SCREEN);
  });
});
