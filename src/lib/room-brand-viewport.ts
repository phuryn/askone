import "server-only";
import { cookies } from "next/headers";
import type { Viewport } from "next";
import type { BrandScale } from "./brand-scale";
import { EMBED_THEME_COOKIE, THEME_COLORS, THEME_COOKIE, themePreference } from "./theme";

/** Next merges supplied fields into the root viewport. An empty object leaves
 * the root's device sizing and AskOne theme in place. */
export async function roomBrandViewport(brand: BrandScale | null | undefined, options: {
  wall?: boolean; embed?: boolean;
} = {}): Promise<Viewport> {
  if (options.wall) return { colorScheme: "dark", themeColor: brand?.dark.tokens["--house"] ?? THEME_COLORS.dark };
  if (!brand) return {};
  const theme = themePreference((await cookies()).get(options.embed ? EMBED_THEME_COOKIE : THEME_COOKIE)?.value);
  return {
    colorScheme: theme === "system" ? "dark light" : theme,
    themeColor: theme === "system" ? [
      { media: "(prefers-color-scheme: light)", color: brand.light.tokens["--house"] },
      { media: "(prefers-color-scheme: dark)", color: brand.dark.tokens["--house"] },
    ] : brand[theme].tokens["--house"],
  };
}
