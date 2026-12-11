export const BRAND_PRESETS = {
  lake: "#2563EB",
  lagoon: "#0E9AA7",
  grape: "#7C3AED",
} as const;

export const BRAND_SCHEMES = ["askone", "lake", "lagoon", "grape", "custom"] as const;
export type BrandScheme = (typeof BRAND_SCHEMES)[number];

export class BrandColorError extends Error {
  constructor() {
    super("Enter a colour in #RGB or #RRGGBB format.");
    this.name = "BrandColorError";
  }
}

const MODES = ["dark", "light"] as const;
type Mode = (typeof MODES)[number];
type RGB = [number, number, number];
type FillAdjustment = "exact" | "label" | "ground" | "both";

const STEPS = {
  dark: {
    house: [.178, .013], panel: [.213, .022], panel2: [.246, .027], raise: [.279, .034],
    text: [.954, .011], mute: [.660, .036], faint: [.493, .037],
  },
  light: {
    // Grounds at about AskOne's own chroma (page .009, panel-2 .014, raise .020 in OKLCH) at full
    // saturation (x1.3): a page-sized tint reads stronger than its swatch and the eye adapts to it
    // over a working session (owner, 2026-12-08: "making backgrounds less colorful").
    house: [.962, .008], panel: [1, 0], panel2: [.938, .011], raise: [.902, .016],
    text: [.215, .032], mute: [.494, .037], faint: [.624, .034],
  },
} as const;
const WASH = { dark: [[.262, .020], [.224, .018]], light: [[.983, .013], [.958, .012]] } as const;
const ALPHA = { dark: [.40, .11, .05], light: [.50, .06, .04] } as const;
const ROSE = { dark: "#FF7A7A", light: "#B12F46" } as const;
const MINT = { dark: "#63D9A8", light: "#237452" } as const;
const GROUND_KEYS = ["house", "panel", "panel2"] as const;
const INK_GROUNDS = [...GROUND_KEYS, "raise"] as const;
const SEPARATION = 1.5;
const TEXT_FLOOR = 4.5;
const LIGHTNESS_STEP = .004;
const WHITE = "#FFFFFF";

const WARNINGS = {
  rose: "close to the error colour (rose)",
  mint: "close to the answered colour (mint)",
  grey: "no hue: live is shown by motion and words only",
} as const;
type BrandWarning = (typeof WARNINGS)[keyof typeof WARNINGS];

export function normalizeHex(value: unknown): string {
  if (typeof value !== "string" || !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value)) {
    throw new BrandColorError();
  }
  const hex = value.toUpperCase();
  return hex.length === 4 ? `#${[...hex.slice(1)].map(channel => channel.repeat(2)).join("")}` : hex;
}

function hexToRgb(hex: string): RGB {
  const packed = Number.parseInt(hex.slice(1), 16);
  return [packed >> 16, (packed >> 8) & 255, packed & 255];
}

function toLinear(channel: number): number {
  const srgb = channel / 255;
  return srgb <= .04045 ? srgb / 12.92 : ((srgb + .055) / 1.055) ** 2.4;
}

function toSrgb(channel: number): number {
  return channel <= .0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - .055;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundByte(channel: number): number {
  const rounded = Math.round(channel);
  // At an exact midpoint, round to even as the Python prototype does.
  return channel === rounded - .5 && rounded % 2 === 1 ? rounded - 1 : rounded;
}

function rgbToHex(rgb: RGB): string {
  const channels = rgb.map(channel => roundByte(clamp(channel, 0, 1) * 255).toString(16).padStart(2, "0"));
  return `#${channels.join("").toUpperCase()}`;
}

function hexToOklch(hex: string): [lightness: number, chroma: number, hue: number] {
  const [r, g, b] = hexToRgb(hex).map(toLinear);
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
  const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
  const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  const lightness = .2104542553 * l + .7936177850 * m - .0040720468 * s;
  const a = 1.9779984951 * l - 2.4285922050 * m + .4505937099 * s;
  const bb = .0259040371 * l + .7827717662 * m - .8086757660 * s;
  return [lightness, Math.hypot(a, bb), (Math.atan2(bb, a) * 180 / Math.PI + 360) % 360];
}

function oklabToSrgb(lightness: number, a: number, b: number): RGB {
  const l = (lightness + .3963377774 * a + .2158037573 * b) ** 3;
  const m = (lightness - .1055613458 * a - .0638541728 * b) ** 3;
  const s = (lightness - .0894841775 * a - 1.2914855480 * b) ** 3;
  return [
    toSrgb(4.0767416621 * l - 3.3077115913 * m + .2309699292 * s),
    toSrgb(-1.2684380046 * l + 2.6097574011 * m - .3413193965 * s),
    toSrgb(-.0041960863 * l - .7034186147 * m + 1.7076147010 * s),
  ];
}

/** Fit sRGB by reducing chroma at fixed hue and lightness. */
export function oklchToHex(lightness: number, chroma: number, hue: number): string {
  const radians = hue * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  let rgb = oklabToSrgb(lightness, chroma * cos, chroma * sin);
  for (let step = 1; step < 60 && rgb.some(channel => channel < -1e-4 || channel > 1 + 1e-4); step++) {
    chroma *= .95;
    rgb = oklabToSrgb(lightness, chroma * cos, chroma * sin);
  }
  return rgbToHex(rgb);
}

function luminance([r, g, b]: RGB): number {
  return .2126 * toLinear(r) + .7152 * toLinear(g) + .0722 * toLinear(b);
}

function hexLuminance(hex: string): number {
  return luminance(hexToRgb(hex));
}

function contrast(first: number, second: number): number {
  return (Math.max(first, second) + .05) / (Math.min(first, second) + .05);
}

function composite(foreground: string, alpha: number, background: string): RGB {
  const [r, g, b] = hexToRgb(foreground);
  const [bgR, bgG, bgB] = hexToRgb(background);
  return [
    alpha * r + (1 - alpha) * bgR,
    alpha * g + (1 - alpha) * bgG,
    alpha * b + (1 - alpha) * bgB,
  ];
}

function rgba(hex: string, alpha: number): string {
  return `rgba(${hexToRgb(hex).join(", ")}, ${alpha})`;
}

function minContrast(foreground: number, backgrounds: readonly number[]): number {
  return Math.min(...backgrounds.map(background => contrast(foreground, background)));
}

function huesApart(first: number, second: number): number {
  const distance = Math.abs(first - second);
  return Math.min(distance, 360 - distance);
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

function stepText(hex: string, lightness: number, chroma: number, hue: number, mode: Mode,
  backgrounds: readonly number[], floor: number): string {
  const step = mode === "dark" ? LIGHTNESS_STEP : -LIGHTNESS_STEP;
  while (minContrast(hexLuminance(hex), backgrounds) < floor && lightness > 0 && lightness < 1) {
    lightness += step;
    hex = oklchToHex(lightness, chroma, hue);
  }
  return hex;
}

function ground(mode: Mode, hue: number, saturation: number) {
  const steps = STEPS[mode];
  const tint = ([lightness, chroma]: readonly [number, number]) => oklchToHex(lightness, chroma * saturation, hue);
  const house = tint(steps.house);
  const panel = mode === "light" ? WHITE : tint(steps.panel);
  const panel2 = tint(steps.panel2);
  const raise = tint(steps.raise);
  const elevated = [house, panel, panel2, raise].map(hexLuminance);
  const ink = (key: "text" | "mute" | "faint", backgrounds: readonly number[], floor: number) => {
    const [lightness, chroma] = steps[key];
    return stepText(tint(steps[key]), lightness, chroma * saturation, hue, mode, backgrounds, floor);
  };
  return {
    house, panel, panel2, raise,
    text: ink("text", elevated, 7),
    mute: ink("mute", elevated, TEXT_FLOOR),
    faint: ink("faint", [hexLuminance(panel)], mode === "dark" ? 2.8 : 3),
  };
}

function fillFor(input: string, lightness: number, chroma: number, hue: number,
  grounds: readonly number[], darkInk: string): { fill: string; fillAdjustment: FillAdjustment } {
  const darkInkLum = hexLuminance(darkInk);
  const adjustmentFor = (hex: string): FillAdjustment => {
    const lum = hexLuminance(hex);
    const label = Math.max(contrast(darkInkLum, lum), contrast(1, lum)) < TEXT_FLOOR;
    const ground = minContrast(lum, grounds) < SEPARATION;
    if (label && ground) return "both";
    if (label) return "label";
    if (ground) return "ground";
    return "exact";
  };
  const fillAdjustment = adjustmentFor(input);
  if (fillAdjustment === "exact") return { fill: input, fillAdjustment };

  // Visit the prototype's .001 grid by distance, lower lightness first on a tie.
  // The first passing colour is the same result as scanning the whole grid.
  let lower = Math.floor(lightness * 1000);
  let upper = lower + 1;
  while (lower >= 0 || upper <= 1000) {
    const useLower = lower >= 0 && (upper > 1000 || lightness - lower / 1000 <= upper / 1000 - lightness);
    const candidate = oklchToHex((useLower ? lower-- : upper++) / 1000, chroma, hue);
    if (adjustmentFor(candidate) === "exact") return { fill: candidate, fillAdjustment };
  }
  throw new Error("Brand palette has no readable fill.");
}

function palette(mode: Mode, input: string, lightness: number, chroma: number, hue: number,
  darkInk: string, darkGround: ReturnType<typeof ground>, saturation: number) {
  const t = mode === "dark" ? darkGround : ground(mode, hue, saturation);
  const grounds = GROUND_KEYS.map(key => t[key]);
  const groundLuminances = grounds.map(hexLuminance);
  const { fill, fillAdjustment } = fillFor(input, lightness, chroma, hue, groundLuminances, darkInk);
  const fillLum = hexLuminance(fill);
  const label = contrast(hexLuminance(darkInk), fillLum) >= contrast(1, fillLum) ? darkInk : WHITE;
  const labelLum = hexLuminance(label);
  const [fillLightness, fillChroma] = hexToOklch(fill);
  const chipRgb = grounds.map(surface => composite(fill, .14, surface));
  const chipGrounds = chipRgb.map(luminance);
  // Keep the prototype's 8-bit check, and check the unrounded blend as the CSS paints it.
  const roundedChipGrounds = chipRgb.map(([r, g, b]) => luminance([roundByte(r), roundByte(g), roundByte(b)]));
  const accentGrounds = [...groundLuminances, ...chipGrounds, ...roundedChipGrounds];
  const accent = stepText(fill, fillLightness, fillChroma, hue, mode, accentGrounds, TEXT_FLOOR);
  const accentLum = hexLuminance(accent);
  const hoverLightness = clamp(fillLightness + (label === WHITE ? -.06 : .06), .02, .99);
  const hover = oklchToHex(hoverLightness, fillChroma, hue);
  const [edgeAlpha, hoverAlpha, pinnedAlpha] = ALPHA[mode];
  const washStrength = Math.min(1, chroma / .08);
  const wash = ([l, c]: readonly [number, number]) => `oklch(${(l * 100).toFixed(1)}% ${(c * washStrength).toFixed(3)} ${hue.toFixed(1)})`;
  const tokens = {
    "--house": t.house,
    "--panel": t.panel,
    "--panel-2": t.panel2,
    "--raise": t.raise,
    "--overlay-backdrop": rgba(darkGround.house, .65),
    "--text": t.text,
    "--mute": t.mute,
    "--faint": t.faint,
    "--line": rgba(t.text, .10),
    "--line-strong": rgba(t.text, edgeAlpha),
    "--hover": rgba(t.text, hoverAlpha),
    "--amber": fill,
    "--amber-hover": hover,
    "--amber-text": accent,
    "--amber-dim": rgba(fill, .14),
    "--amber-ink": label,
    "--amber-glow": rgba(fill, .45),
    "--amber-ring": rgba(fill, .40),
    "--amber-pulse": rgba(fill, .55),
    "--amber-panel-wash": wash(WASH[mode][0]),
    "--amber-marquee-wash": wash(WASH[mode][1]),
    "--data-ink": rgba(t.text, .55),
    "--pinned-wash": rgba(t.text, pinnedAlpha),
    "--mint": MINT[mode],
    "--mint-ring": rgba(MINT[mode], .35),
    "--rose": ROSE[mode],
    "--rose-hover": rgba(ROSE[mode], mode === "dark" ? .12 : .08),
  };
  const raiseLum = hexLuminance(t.raise);
  const checks = {
    "text": round(minContrast(hexLuminance(t.text), INK_GROUNDS.map(key => hexLuminance(t[key]))), 2),
    "mute": round(minContrast(hexLuminance(t.mute), groundLuminances), 2),
    "rose": round(minContrast(hexLuminance(ROSE[mode]), groundLuminances), 2),
    "mint": round(minContrast(hexLuminance(MINT[mode]), groundLuminances), 2),
    "label on fill": round(contrast(labelLum, fillLum), 2),
    "label on hover": round(contrast(labelLum, hexLuminance(hover)), 2),
    "accent text": round(minContrast(accentLum, groundLuminances), 2),
    "accent text on live chip": round(minContrast(accentLum, chipGrounds), 2),
    "fill vs page": round(minContrast(fillLum, groundLuminances), 2),
    "line-strong": round(Math.min(...grounds.map((surface, index) => contrast(luminance(composite(t.text, edgeAlpha, surface)), groundLuminances[index]))), 2),
    "data-ink on raise": round(contrast(luminance(composite(t.text, .55, t.raise)), raiseLum), 2),
  };
  return { tokens, checks, fillAdjustment } as const;
}

export type BrandScale = Readonly<{
  input: string;
  oklch: readonly [lightness: number, chroma: number, hue: number];
  warnings: readonly BrandWarning[];
}> & Readonly<Record<Mode, ReturnType<typeof palette>>>;

/** Generate both palettes from one strict sRGB hex colour. */
export function brandScale(colour: unknown): BrandScale {
  const input = normalizeHex(colour);
  const [lightness, chroma, measuredHue] = hexToOklch(input);
  const grey = chroma < .02;
  const hue = grey ? 0 : measuredHue;
  const saturation = grey ? 0 : Math.min(1.3, chroma / .08);
  const warnings: BrandWarning[] = [];
  if (chroma >= .04 && huesApart(hue, 18) < 30) warnings.push(WARNINGS.rose);
  if (chroma >= .04 && huesApart(hue, 163) < 30) warnings.push(WARNINGS.mint);
  if (grey) warnings.push(WARNINGS.grey);

  const darkGround = ground("dark", hue, saturation);
  const darkInk = oklchToHex(.19, grey ? 0 : .04, hue);
  const [dark, light] = MODES.map(mode => palette(mode, input, lightness, chroma, hue, darkInk, darkGround, saturation));
  return { input, oklch: [round(lightness, 3), round(chroma, 3), Math.round(hue)], warnings, dark, light };
}

export function resolveBrandScale(scheme: BrandScheme, colour?: string | null): BrandScale | null {
  if (scheme === "askone") return null;
  return brandScale(scheme === "custom" ? colour : BRAND_PRESETS[scheme]);
}

export function isBrandScheme(value: unknown): value is BrandScheme {
  return BRAND_SCHEMES.some(scheme => scheme === value);
}

export function storedBrandScale(scheme: unknown, color: unknown): BrandScale | null {
  if (!isBrandScheme(scheme)) return null;
  try {
    const parsed = color == null ? null : normalizeHex(color);
    return resolveBrandScale(scheme, parsed);
  } catch (error) {
    if (error instanceof BrandColorError) return null;
    throw error;
  }
}

const CSS_TOKENS = [
  "--house", "--panel", "--panel-2", "--raise", "--overlay-backdrop", "--text", "--mute", "--faint",
  "--line", "--line-strong", "--hover", "--amber", "--amber-hover", "--amber-text", "--amber-dim",
  "--amber-ink", "--amber-glow", "--amber-ring", "--amber-pulse", "--amber-panel-wash",
  "--amber-marquee-wash", "--data-ink", "--pinned-wash",
] as const;
const CSS_COLOUR = /^(?:#[0-9A-F]{6}|rgba\(\d{1,3}, \d{1,3}, \d{1,3}, 0\.\d+\)|oklch\(\d{1,3}\.\d% 0\.\d{3} \d{1,3}\.\d\))$/;

/** Load after tokens.css. Resetting the theme in a preview starts from the kit
 * palette, so AskOne remains a selectable specimen on a branded page. */
export function brandCss(scale: BrandScale): string {
  const declarations = (mode: Mode) => CSS_TOKENS.map(token => {
    const value = scale[mode].tokens[token];
    if (typeof value !== "string" || !CSS_COLOUR.test(value)) throw new BrandColorError();
    return `  ${token}: ${value};`;
  }).join("\n");
  const dark = declarations("dark");
  const light = declarations("light");
  const outsidePreview = ":where(:not([data-brand-preview]))";
  return `:root,\n[data-theme="dark"]${outsidePreview} {\n${dark}\n}\n\n[data-theme="light"]${outsidePreview} {\n${light}\n}\n\n`
    + `@media (prefers-color-scheme: light) {\n  :root:not([data-theme="dark"]) {\n${light.replace(/^/gm, "  ")}\n  }\n}\n`;
}
