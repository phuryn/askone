"use client";

import { useEffect } from "react";
import { brandCss, type BrandScale } from "@/lib/brand-scale";
import { THEME_COLORS } from "@/lib/theme";

export function LiveRoomBrand({ brand, nonce, wall = false }: { brand: BrandScale | null; nonce?: string; wall?: boolean }) {
  const light = brand?.light.tokens["--house"] ?? THEME_COLORS.light;
  const dark = brand?.dark.tokens["--house"] ?? THEME_COLORS.dark;
  useEffect(() => {
    // The server sets the initial viewport, including the visitor's theme.
    // Keep its media selectors and update their colours when the room repaints.
    const changed: { meta: HTMLMetaElement; before: string; after: string }[] = [];
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      const theme = meta.media ? (meta.media.includes("light") ? "light" : "dark") : document.documentElement.dataset.theme;
      const after = !wall && theme === "light" ? light : dark;
      if (meta.content === after) continue;
      changed.push({ meta, before: meta.content, after });
      meta.content = after;
    }
    return () => {
      for (const { meta, before, after } of changed) {
        if (meta.content === after) meta.content = before;
      }
    };
  }, [light, dark, wall]);

  return brand ? <style nonce={nonce} data-room-brand="">{brandCss(brand)}</style> : null;
}
