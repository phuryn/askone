import { BRAND_PRESETS, BrandColorError, isBrandScheme, normalizeHex, type BrandScheme } from "./brand-scale";

export type BrandChoice = { scheme: BrandScheme; color: string | null };
export const DEFAULT_BRAND: BrandChoice = { scheme: "askone", color: null };
export const PREMIUM_BRANDING_OFFER = "your colours on organization pages, plus your logo and colours on audience phones and the wall";
export const BRAND_OPTIONS = {
  askone: { name: "AskOne", description: "Amber on plum. Our default." },
  lake: { name: "Lake", description: "Blue, on a blue-tinted page." },
  lagoon: { name: "Lagoon", description: "Teal, on a teal-tinted page." },
  grape: { name: "Grape", description: "Violet, on a violet-tinted page." },
  custom: { name: "Your colour", description: "One colour. We work out the rest, light and dark." },
} as const;

export function brandChoice(scheme: unknown, color: unknown): BrandChoice | null {
  if (!isBrandScheme(scheme)) return null;
  if (scheme !== "custom") return { scheme, color: null };
  try {
    return { scheme, color: normalizeHex(color) };
  } catch (error) {
    if (error instanceof BrandColorError) return null;
    throw error;
  }
}

export function brandColorField(field: string, lastValid: string = BRAND_PRESETS.lake) {
  const color = brandChoice("custom", field)?.color ?? null;
  return { field, color, picker: (color ?? lastValid).toLowerCase() };
}

/** `unstamped` counts rooms in any state that still have no branding stamp,
 *  for example when a workspace upgrades and has yet to save on Premium. */
export function brandCallout(branding: boolean, hadBrandedRooms: boolean, saved: BrandChoice, selected: BrandChoice | null,
  unstamped: number) {
  if (!branding) return hadBrandedRooms ? "downgraded" : "free";
  if (selected?.scheme !== saved.scheme || selected.color !== saved.color) return "unsaved";
  return unstamped > 0 ? "pending" : "applied";
}

export function showBrandBanner(canManage: boolean, branding: boolean, dismissedAt: string | null, savedAt: string | null) {
  return canManage && !branding && dismissedAt === null && savedAt === null;
}

export function brandChoiceLabel(scheme: BrandScheme) {
  return scheme === "custom" ? "your colour" : BRAND_OPTIONS[scheme].name;
}
