import { describe, expect, it } from "vitest";
import { brandCallout, brandChoice, brandColorField, DEFAULT_BRAND, showBrandBanner } from "@/lib/branding";

describe("brand settings", () => {
  it("uses the last good colour for the native picker and accepts picker values in the hex field", () => {
    const short = brandColorField("#aBc");
    expect(short).toEqual({ field: "#aBc", color: "#AABBCC", picker: "#aabbcc" });
    const invalid = brandColorField("#not-a-colour", short.picker);
    expect(invalid).toEqual({ field: "#not-a-colour", color: null, picker: "#aabbcc" });
    expect(brandColorField("#765432", invalid.picker)).toEqual({ field: "#765432", color: "#765432", picker: "#765432" });
  });

  it("normalizes persisted custom colours and rejects invalid schemes and colour syntax", () => {
    expect(brandChoice("custom", "#abc")).toEqual({ scheme: "custom", color: "#AABBCC" });
    expect(brandChoice("custom", "red")).toBeNull();
    expect(brandChoice("lake", "#bad")).toEqual({ scheme: "lake", color: null });
    expect(brandChoice("foreign", "#abc")).toBeNull();
  });

  it("distinguishes Free, Premium applied, Premium editing and downgrade", () => {
    const lake = { scheme: "lake", color: null } as const;
    expect(brandCallout(false, false, DEFAULT_BRAND, lake, 0)).toBe("free");
    expect(brandCallout(true, false, lake, lake, 0)).toBe("applied");
    expect(brandCallout(true, true, lake, DEFAULT_BRAND, 0)).toBe("unsaved");
    expect(brandCallout(true, true, lake, null, 0)).toBe("unsaved");
    expect(brandCallout(false, true, lake, lake, 0)).toBe("downgraded");
    // Round 014-p2-2: a Free host keeps Lake, upgrades, and comes back with a
    // room still stamped Free. That is not "Applied." until Save stamps it.
    expect(brandCallout(true, false, lake, lake, 1)).toBe("pending");
    expect(brandCallout(true, false, lake, DEFAULT_BRAND, 1)).toBe("unsaved");
  });

  it.each([
    [true, false, null, null, true], [true, true, null, null, false],
    [false, false, null, null, false], [true, false, "2026-12-07", null, false],
    [true, false, null, "2026-12-07", false],
  ] as const)("shows the banner for canManage=%s, branding=%s, dismissal=%s and save=%s: %s", (manage, branding, dismissed, saved, visible) => {
    expect(showBrandBanner(manage, branding, dismissed, saved)).toBe(visible);
  });
});
