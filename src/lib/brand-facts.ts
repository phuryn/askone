/** Also loaded directly by Node's brand generator. Keep it free of runtime imports. */
const logoWidths = [512, 1024, 2048] as const;

export const BRAND_ASSETS = [
  { base: "askone-logo", title: "Logo for light backgrounds", theme: "light", widths: logoWidths },
  { base: "askone-logo-dark", title: "Logo for dark backgrounds", theme: "dark", widths: logoWidths },
  { base: "askone-mark", title: "App icon", theme: "light", widths: [64, 128, 256, 512, 1024] },
] as const;

export const LOGO_FILES = {
  logo: `/brand/${BRAND_ASSETS[0].base}.svg`,
  logoDark: `/brand/${BRAND_ASSETS[1].base}.svg`,
  kit: "/brand/askone-brand-kit.zip",
} as const;

export function pngWidths(widths: readonly number[]) {
  return `${widths.slice(0, -1).join(", ")} and ${widths.at(-1)} px`;
}

export const BRAND_USAGE = [
  "The logo PNGs have transparent backgrounds; the mark keeps its dark tile.",
  "Please don't recolour, stretch or rearrange the logo.",
  `The AskOne name and logo belong to HURYN Sp. z o.o. You may use them to refer to
AskOne, for example to show that a session uses it, but not in a way that
suggests AskOne endorses you or your product.`,
] as const;

export function readBrandFacts(css: string) {
  const styles = css.replace(/\r\n/g, "\n");
  function token(palette: "light" | "dark", name: string) {
    const opener = palette === "dark" ? ':root,\n[data-theme="dark"] {' : '[data-theme="light"] {';
    const start = styles.indexOf(opener);
    if (start < 0) throw new Error(`No ${palette} palette in tokens.css`);
    const block = styles.slice(start, styles.indexOf("\n}", start));
    const value = block.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1].trim();
    if (!value) throw new Error(`No --${name} in the ${palette} palette`);
    return value;
  }
  function font(name: string) {
    const value = styles.match(new RegExp(`^\\s*--${name}:\\s*"([^"]+)"`, "m"))?.[1];
    if (!value) throw new Error(`No --${name} in tokens.css`);
    return value;
  }
  return {
    lamp: token("light", "mark-accent").toUpperCase(),
    lampDark: token("dark", "mark-accent").toUpperCase(),
    ink: token("light", "mark-text").toUpperCase(),
    inkDark: token("dark", "mark-text").toUpperCase(),
    displayFont: font("font-display"),
    bodyFont: font("font-body"),
  };
}

export function brandReadme({ lamp, ink, inkDark }: ReturnType<typeof readBrandFacts>) {
  const [light, dark, mark] = BRAND_ASSETS;
  return [
    "AskOne brand kit",
    "",
    `${light.base}: the logo for light backgrounds, as SVG and ${pngWidths(light.widths)} wide PNGs.`,
    `${dark.base}: the logo for dark backgrounds, in the same formats and widths.`,
    `${mark.base}: the square app icon, as SVG and ${pngWidths(mark.widths)} PNGs.`,
    "",
    `${BRAND_USAGE[0]} The lamp`,
    `is ${lamp}. The wordmark is ${ink} on light backgrounds and ${inkDark}`,
    "on dark ones.",
    BRAND_USAGE[1],
    "",
    BRAND_USAGE[2],
    "",
  ].join("\n");
}
