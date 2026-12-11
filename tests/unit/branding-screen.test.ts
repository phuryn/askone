import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { BrandSaveState } from "@/app/branding-actions";
import { Branding } from "@/components/screens/Branding";
import { ORGANIZATION_CHANGED_ERROR } from "@/lib/organization-binding";

const saveState = vi.hoisted(() => vi.fn<() => BrandSaveState>());
vi.mock("@/app/branding-actions", () => ({ saveBranding: vi.fn() }));
vi.mock("@/app/logo-actions", () => ({ saveWorkspaceLogo: vi.fn() }));
vi.mock("react", async importOriginal => ({
  ...await importOriginal<typeof import("react")>(),
  useActionState: () => [saveState(), vi.fn(), false],
}));
// The room action must render even when the Next link component is unusable.
vi.mock("next/link", () => ({ default: () => { throw new Error("Expected a plain anchor"); } }));

const props = {
  organization: "org-a", branding: true, canBilling: false, saved: { scheme: "lake", color: null } as const,
  savedDate: null, initialLogo: null, active: 1, unstamped: 0, hadBrandedRooms: true,
  newestOpenRoomCode: "ABC123",
} satisfies ComponentProps<typeof Branding>;

function render(overrides: Partial<ComponentProps<typeof Branding>>, result: BrandSaveState) {
  saveState.mockReturnValue(result);
  const resolved: ComponentProps<typeof Branding> = { ...props, ...overrides };
  return renderToStaticMarkup(createElement(Branding, resolved));
}

describe("branding confirmation", () => {
  it("marks the stored palette in Colours and names it in the audience preview and applied note", () => {
    const markup = render({ saved: { scheme: "custom", color: "#FFD400" },
      savedDate: { iso: "2026-12-08", label: "Dec 8" } }, {});
    expect(markup.match(/class="choice__badge"/g)).toHaveLength(1);
    expect(markup).toContain('Your colour<span class="choice__badge">Saved</span>');
    expect(markup).toContain('class="panel__count">#FFD400</span>');
    expect(markup).toContain("Your organization pages use #FFD400.");
  });

  it("shows where a Premium save is live and opens one public room in a new tab", () => {
    const markup = render({}, { updated: 0, applied: true });
    expect(markup).toContain("Your branding is live now on all your rooms.");
    expect(markup).toContain("on phones, on the wall, and in the Zoom and Google Meet audience panels");
    expect(markup).toContain("Your organization pages use Lake.");
    expect(markup.match(/href="\/r\/ABC123"/g)).toHaveLength(1);
    expect(markup).toMatch(/<a [^>]*href="\/r\/ABC123"[^>]*target="_blank"[^>]*>/);
  });

  it("confirms a save in an empty workspace without claiming that a room is branded", () => {
    const markup = render({ active: 0, hadBrandedRooms: false, newestOpenRoomCode: null }, { updated: 0, applied: true });
    expect(markup).toContain("Saved. Your organization pages use Lake.");
    expect(markup).not.toContain("live now");
    expect(markup).not.toContain('href="/r/');
  });

  it("confirms branding on closed rooms when there is no open room to link to", () => {
    const markup = render({ active: 0, newestOpenRoomCode: null }, { updated: 1, applied: true });
    expect(markup).toContain("Your branding is live now on all your rooms.");
    expect(markup).not.toContain('href="/r/');
  });

  it("keeps the Free save confirmation and has no room link", () => {
    const markup = render({ branding: false, active: 0, hadBrandedRooms: false }, { updated: 0, applied: false });
    expect(markup).toContain("Choice saved. After you upgrade, your organization pages and rooms you open use it.");
    expect(markup).not.toContain('href="/r/');
  });

  it.each([[1, "1 room still shows"], [3, "3 rooms still show"]])("names %i unstamped rooms before Save", (unstamped, words) => {
    const markup = render({ unstamped }, {});
    expect(markup).toContain(`${words} AskOne’s look`);
    expect(markup).not.toContain('href="/r/');
  });

  it("embeds the bound organization in Colours and Logo and renders cross-tab refusals cleanly", () => {
    const markup = render({}, { error: ORGANIZATION_CHANGED_ERROR });
    const inputs = markup.match(/<input\b[^>]*\bname="organization"[^>]*>/g) ?? [];
    expect(inputs).toHaveLength(2);
    for (const input of inputs) {
      expect(input).toContain('type="hidden"');
      expect(input).toContain('value="org-a"');
    }
    expect(markup).toContain(ORGANIZATION_CHANGED_ERROR);
    expect(markup).not.toContain("Saved.");
    expect(markup).not.toContain("Choice saved.");
  });
});
