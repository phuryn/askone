import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { themeTokens } from "./support/theme-tokens";

// Real root layout, ThemeProvider/Switch and generateViewport. Next request
// adapters/fonts and Clerk/Clarity are mocked; this checks the server render
// contract, while browser specs prove Next turns viewport data into live meta.
const mocks = vi.hoisted(() => ({ cookie: vi.fn(), headers: vi.fn(), clerk: vi.fn(), clarity: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: mocks.cookie }), headers: async () => ({ get: mocks.headers }) }));
vi.mock("next/font/google", () => ({
  Figtree: () => ({ variable: "figtree" }), Bricolage_Grotesque: () => ({ variable: "bricolage" }),
}));
vi.mock("@clerk/nextjs", () => ({
  ClerkProvider: ({ children, ...props }: { children: ReactNode }) => {
    mocks.clerk(props);
    return children;
  },
}));
vi.mock("@/components/Clarity", () => ({
  CLARITY_PROJECT_ID: "layout-test-project",
  Clarity: (props: unknown) => { mocks.clarity(props); return null; },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
import RootLayout, { generateViewport } from "@/app/layout";
import { ThemeSwitch } from "@/components/ThemeSwitch";
import { resolveBrandScale } from "@/lib/brand-scale";
import { roomBrandViewport } from "@/lib/room-brand-viewport";
import { preferenceForChoice, THEME_COOKIE } from "@/lib/theme";

beforeEach(() => { vi.clearAllMocks(); mocks.headers.mockReturnValue("test-nonce"); });
describe("cookie-driven root HTML and viewport", () => {
  it.each([null, "1", "unknown"])("omits Clarity without explicit proxy approval (%s)", async privacy => {
    mocks.headers.mockImplementation(name => name === "x-askone-follow-privacy" ? privacy : "web");
    renderToStaticMarkup(await RootLayout({ children: null }));
    expect(mocks.clarity).not.toHaveBeenCalled();
  });
  it("iframe HTML mounts neither Clerk nor Clarity and reads only the partitioned theme", async () => {
    mocks.headers.mockImplementation(name => name === "x-askone-surface" ? "embed" : "test-nonce");
    mocks.cookie.mockImplementation(name => ({ value: name === "askone-embed-theme" ? "light" : "dark" }));
    const html = renderToStaticMarkup(await RootLayout({ children: createElement(ThemeSwitch) }));
    expect(html).toContain('data-theme="light"');
    expect((await generateViewport()).colorScheme).toBe("light");
    expect(mocks.clerk).not.toHaveBeenCalled(); expect(mocks.clarity).not.toHaveBeenCalled();
    expect(mocks.cookie).not.toHaveBeenCalledWith("askone-theme");
  });
  it("the audience's room keeps Clarity and the site theme but mounts no Clerk UI", async () => {
    mocks.headers.mockImplementation(name => name === "x-askone-surface" ? "room" : name === "x-askone-follow-privacy" ? "0" : "test-nonce");
    mocks.cookie.mockImplementation(name => name === THEME_COOKIE ? { value: "light" } : undefined);
    const html = renderToStaticMarkup(await RootLayout({ children: createElement(ThemeSwitch) }));
    expect(html).toContain('data-theme="light"');
    expect(mocks.clerk).not.toHaveBeenCalled();
    expect(mocks.clarity).toHaveBeenCalledExactlyOnceWith({ projectId: "layout-test-project", nonce: "test-nonce" });
    expect(html).toMatch(/<body\s+data-clarity-mask="True"[^>]*>/);
    expect(mocks.cookie).toHaveBeenCalledWith("askone-theme");
  });
  it("member and marketing documents mount Clerk and Clarity inside a document with a masked body", async () => {
    mocks.headers.mockImplementation(name => name === "x-askone-surface" ? "web" : name === "x-askone-follow-privacy" ? "0" : "test-nonce");
    mocks.cookie.mockReturnValue(undefined);
    const html = renderToStaticMarkup(await RootLayout({ children: createElement(ThemeSwitch) }));
    expect(mocks.clerk).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      nonce: "test-nonce",
      signInFallbackRedirectUrl: "/rooms",
      signUpFallbackRedirectUrl: "/rooms",
      afterSignOutUrl: "/",
    }));
    expect(mocks.clerk.mock.calls[0][0]).not.toHaveProperty("dynamic");
    expect(mocks.clarity).toHaveBeenCalledExactlyOnceWith({ projectId: "layout-test-project", nonce: "test-nonce" });
    // The mask must cover the document body itself, where Clerk can append portals.
    expect(html).toMatch(/<body\s+data-clarity-mask="True"[^>]*>/);
  });
  it.each([undefined, "light", "dark", "invalid"])("renders the cookie %s without a client guess", async value => {
    mocks.cookie.mockImplementation(name => name === THEME_COOKIE && value ? { value } : undefined);
    const html = renderToStaticMarkup(await RootLayout({ children: createElement(ThemeSwitch) }));
    const viewport = await generateViewport();
    expect(html).toContain('class="figtree bricolage"');
    const explicit = value === "light" || value === "dark";
    if (explicit) {
      expect(html).toContain(`data-theme="${value}"`);
      expect(viewport.colorScheme).toBe(value);
      expect(viewport.themeColor).toBe(themeTokens[value]["--house"]);
    } else {
      expect(html).not.toContain("data-theme=");
      expect(viewport.colorScheme).toBe("dark light");
      expect(viewport.themeColor).toEqual([
        { media: "(prefers-color-scheme: light)", color: themeTokens.light["--house"] },
        { media: "(prefers-color-scheme: dark)", color: themeTokens.dark["--house"] },
      ]);
    }
    const buttons = [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)];
    expect(buttons).toHaveLength(1);
    const [, attrs, children] = buttons[0];
    expect(attrs).toContain('class="mono-action mono-action--icon mono-action--quiet theme-switch"');
    expect(attrs).toContain('type="button"');
    expect(attrs).not.toMatch(/aria-(label|pressed)/);
    expect(children).toMatch(/theme-switch__to-dark" title="Switch to dark theme"><span class="visually-hidden">Switch to dark theme<\/span><svg[^>]*lucide-moon/);
    expect(children).toMatch(/theme-switch__to-light" title="Switch to light theme"><span class="visually-hidden">Switch to light theme<\/span><svg[^>]*lucide-sun/);
    expect(children.match(/aria-hidden="true"/g)).toHaveLength(2);
    expect(html).not.toContain(">System<");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("suppressHydrationWarning");
    expect(mocks.cookie).toHaveBeenCalledWith("askone-theme");
  });
  it.each([
    ["light", "light", "system"], ["dark", "dark", "system"],
    ["light", "dark", "light"], ["dark", "light", "dark"],
  ] as const)("choosing %s on a %s device stores %s", (choice, device, preference) => {
    expect(preferenceForChoice(choice, device)).toBe(preference);
  });
});

describe("room viewport overrides", () => {
  it("pins an unbranded wall to AskOne dark without reading the theme cookie", async () => {
    mocks.cookie.mockReturnValue({ value: "light" });
    for (const embed of [false, true]) {
      await expect(roomBrandViewport(null, { wall: true, embed })).resolves.toEqual({
        colorScheme: "dark", themeColor: themeTokens.dark["--house"],
      });
    }
    expect(mocks.cookie).not.toHaveBeenCalled();
  });

  it("keeps a branded wall's dark colour and leaves the unbranded audience viewport inherited", async () => {
    mocks.cookie.mockReturnValue({ value: "light" });
    const brand = resolveBrandScale("lake")!;
    await expect(roomBrandViewport(brand, { wall: true })).resolves.toEqual({
      colorScheme: "dark", themeColor: brand.dark.tokens["--house"],
    });
    await expect(roomBrandViewport(null)).resolves.toEqual({});
    expect(mocks.cookie).not.toHaveBeenCalled();
  });
});
