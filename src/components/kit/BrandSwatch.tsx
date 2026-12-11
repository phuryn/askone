import type { CSSProperties } from "react";

/** A sample of a validated colour, separate from the page's palette. */
export function BrandSwatch({ color }: { color?: string }) {
  return <span aria-hidden className="brand-swatch" style={color ? { "--swatch": color } as CSSProperties : undefined} />;
}
