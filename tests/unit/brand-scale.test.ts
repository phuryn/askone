import { createHash } from "node:crypto";
import { parse } from "postcss";
import { describe, expect, it } from "vitest";
import { BRAND_PRESETS, BRAND_SCHEMES, BrandColorError, brandCss, brandScale, oklchToHex, resolveBrandScale, type BrandScale } from "@/lib/brand-scale";
import { contrast, parseThemePalettes, systemLightPalette, themeTokens, tokenCss } from "./support/theme-tokens";

const modes = ["dark", "light"] as const;
const floors = {
  "text": 4.5,
  "mute": 4.5,
  "rose": 4.5,
  "mint": 4.5,
  "label on fill": 4.5,
  "label on hover": 4.5,
  "accent text": 4.5,
  "accent text on live chip": 4.5,
  "fill vs page": 1.5,
  "line-strong": 3,
  "data-ink on raise": 3,
} satisfies Record<keyof BrandScale["dark"]["checks"], number>;
const edgeCases = [
  "#000000", "#FFFFFF", "#808080", "#333333", "#CCCCCC", "#0F172A", "#001B44",
  "#FFD000", "#FFE600", "#DC2626", "#16A34A", "#FF00FF", "#00FFFF",
];

function sweep() {
  const grid = new Set<string>();
  for (let hue = 0; hue < 360; hue += 6) {
    for (const chroma of [.02, .06, .10, .15, .20, .26]) {
      for (const lightness of [.25, .35, .45, .55, .65, .75, .85, .93]) {
        grid.add(oklchToHex(lightness, chroma, hue));
      }
    }
  }
  return [...grid, ...edgeCases];
}

function measured(t: BrandScale["dark"]["tokens"]) {
  const grounds = [t["--house"], t["--panel"], t["--panel-2"]];
  const onGrounds = (foreground: string) => Math.min(...grounds.map(ground => contrast(foreground, ground)));
  return {
    "text": Math.min(onGrounds(t["--text"]), contrast(t["--text"], t["--raise"])),
    "mute": onGrounds(t["--mute"]),
    "rose": onGrounds(t["--rose"]),
    "mint": onGrounds(t["--mint"]),
    "label on fill": contrast(t["--amber-ink"], t["--amber"]),
    "label on hover": contrast(t["--amber-ink"], t["--amber-hover"]),
    "accent text": onGrounds(t["--amber-text"]),
    "accent text on live chip": Math.min(...grounds.map(ground => contrast(t["--amber-text"], t["--amber-dim"], ground))),
    "fill vs page": onGrounds(t["--amber"]),
    "line-strong": onGrounds(t["--line-strong"]),
    "data-ink on raise": contrast(t["--data-ink"], t["--raise"]),
  };
}

it("keeps all eleven floors on both palettes across the 2,607-colour prototype sweep", () => {
  const inputs = sweep();
  expect(inputs).toHaveLength(2_607);
  // Hash of the ordered deduplicated Python grid followed by its edge cases.
  expect(createHash("sha256").update(inputs.join("\n")).digest("hex"))
    .toBe("3e23ec993cb277c17ff678b84ec1cc0691762bf835f474bf4c4b9c4cce167e8e");
  const failures: string[] = [];
  let exact = 0;
  for (const hex of inputs) {
    const scale = brandScale(hex);
    for (const mode of modes) {
      const { tokens, checks, fillAdjustment } = scale[mode];
      if (fillAdjustment === "exact") exact++;
      const ratios = measured(tokens);
      for (const check of Object.keys(floors) as (keyof typeof floors)[]) {
        const ratio = ratios[check];
        const reported = checks[check];
        if (!(ratio >= floors[check]) || reported !== Number(ratio.toFixed(2))) {
          failures.push(`${hex} ${mode}, ${check}: ${ratio} (floor ${floors[check]}, reported ${reported})`);
        }
      }
    }
  }
  expect(failures).toEqual([]);
  expect(exact).toBe(4_037);
});

it("keeps chip contrast when rounding the background would hide a miss", () => {
  const { tokens } = brandScale("#AF808E").light;
  expect(tokens["--amber-text"]).toBe("#815563");
  expect(measured(tokens)["accent text on live chip"]).toBeGreaterThanOrEqual(4.5);
});

it.each([
  ["#2563EB", "exact", "exact"],
  ["#1F8A70", "label", "label"],
  ["#000000", "ground", "exact"],
  ["#FFD400", "exact", "ground"],
] as const)("reports why %s is adjusted on each theme", (input, dark, light) => {
  const scale = brandScale(input);
  expect(scale.dark.fillAdjustment).toBe(dark);
  expect(scale.light.fillAdjustment).toBe(light);
});

const parityTokens = ["--amber", "--amber-ink", "--amber-text", "--house", "--panel", "--panel-2", "--raise"] as const;

// Recorded from scale2.py's brand_scale, in parityTokens order.
it.each([
  ["#2563EB", ["#2563EB", "#FFFFFF", "#578EFD", "#0D1119", "#121926", "#182132", "#1D283E"],
    ["#2563EB", "#FFFFFF", "#1552D9", "#EFF3FA", "#FFFFFF", "#E5EBF4", "#D7DFED"]],
  ["#0E9AA7", ["#0E9AA7", "#01181A", "#28A7B4", "#081315", "#061D1F", "#082529", "#052F33"],
    ["#0E9AA7", "#01181A", "#056B75", "#EBF5F6", "#FFFFFF", "#E0EDEF", "#D0E3E5"]],
  ["#7C3AED", ["#7C3AED", "#FFFFFF", "#9C78FD", "#111018", "#191625", "#211D30", "#29243C"],
    ["#7C3AED", "#FFFFFF", "#722BE0", "#F2F1F9", "#FFFFFF", "#EAE9F4", "#DFDCEC"]],
  ["#FFD400", ["#FFD400", "#191300", "#FFD400", "#141109", "#1D1909", "#26200C", "#30280C"],
    ["#E4BE16", "#191300", "#796304", "#F5F2EB", "#FFFFFF", "#EDEBE0", "#E3DFD0"]],
  ["#000000", ["#3E3E3E", "#FFFFFF", "#8C8C8C", "#111111", "#191919", "#212121", "#292929"],
    ["#000000", "#FFFFFF", "#000000", "#F2F2F2", "#FFFFFF", "#EAEAEA", "#DEDEDE"]],
  ["#808080", ["#808080", "#141414", "#969696", "#111111", "#191919", "#212121", "#292929"],
    ["#808080", "#141414", "#606060", "#F2F2F2", "#FFFFFF", "#EAEAEA", "#DEDEDE"]],
  ["#DC2626", ["#DC2626", "#FFFFFF", "#FE574D", "#180E0D", "#251412", "#301A17", "#3C201C"],
    ["#DC2626", "#FFFFFF", "#B71217", "#F9F0EF", "#FFFFFF", "#F4E7E5", "#ECDAD7"]],
  ["#16A34A", ["#16A34A", "#051909", "#29AD54", "#0C130D", "#0F1D12", "#142517", "#182F1C"],
    ["#16A34A", "#051909", "#056F2F", "#EEF4EF", "#FFFFFF", "#E4EDE5", "#D6E3D7"]],
] as const)("matches the Python palette for %s", (hex, dark, light) => {
  const scale = brandScale(hex);
  for (const [mode, expected] of [["dark", dark], ["light", light]] as const) {
    const { tokens, fillAdjustment } = scale[mode];
    expect(parityTokens.map(token => tokens[token])).toEqual(expected);
    expect(fillAdjustment === "exact").toBe(expected[0] === hex);
  }
});

describe("brand scheme inputs", () => {
  it("exports the five choices and resolves presets from their hex inputs", () => {
    expect(BRAND_SCHEMES).toEqual(["askone", "lake", "lagoon", "grape", "custom"]);
    expect(BRAND_PRESETS).toEqual({ lake: "#2563EB", lagoon: "#0E9AA7", grape: "#7C3AED" });
    expect(resolveBrandScale("askone")).toBeNull();
    expect(resolveBrandScale("lake", "#fff")).toEqual(brandScale("#2563EB"));
    expect(resolveBrandScale("lagoon")).toEqual(brandScale("#0E9AA7"));
    expect(resolveBrandScale("grape")).toEqual(brandScale("#7C3AED"));
    expect(resolveBrandScale("custom", "#aBc")).toEqual(brandScale("#AABBCC"));
    expect(brandScale("#aAbBcC").input).toBe("#AABBCC");
    expect(() => resolveBrandScale("custom")).toThrow(BrandColorError);
  });

  const invalid = [undefined, null, 123, ["#abc"], "fff", "#abcd", "#fffFFFff", "#12g456", " #abc", "#abc\n", "#fff;}</style><script>"];
  it.each(invalid.map(colour => ({ colour })))(
    "refuses invalid input $colour before serialization",
    ({ colour }) => { expect(() => brandCss(brandScale(colour))).toThrow(BrandColorError); },
  );

  it("reports rose, mint, and neutral colours as warnings", () => {
    expect(brandScale("#DC2626").warnings).toEqual(["close to the error colour (rose)"]);
    expect(brandScale("#16A34A").warnings).toEqual(["close to the answered colour (mint)"]);
    expect(brandScale("#808080").warnings).toEqual(["no hue: live is shown by motion and words only"]);
    expect(brandScale("#2563EB").warnings).toEqual([]);
  });
});

describe("brand CSS", () => {
  it("uses the base palette selectors and emits just the generated overrides", () => {
    const scale = brandScale("#0E9AA7");
    const css = brandCss(scale);
    function selectors(stylesheet: string, fromBase: boolean) {
      const scopes: string[][] = [];
      parse(stylesheet).walkRules(rule => {
        if (fromBase && !rule.nodes.some(node => node.type === "decl" && node.prop === "--amber")) return;
        const parent = rule.parent;
        const filter = ':where(:not([data-brand-preview]))';
        scopes.push([parent?.type === "atrule" ? `@${parent.name} ${parent.params}` : "",
          ...rule.selectors.map(selector => fromBase && selector.startsWith("[data-theme=") ? selector + filter : selector)]);
      });
      return scopes;
    }
    expect(selectors(css, false)).toEqual(selectors(tokenCss, true));
    const { darkPalette, lightPalette, systemLightPalette } = parseThemePalettes(css, ':where(:not([data-brand-preview]))');
    const fixed = ["--mint", "--mint-ring", "--rose", "--rose-hover"];
    for (const [mode, palette] of [["dark", darkPalette], ["light", lightPalette]] as const) {
      const generated = Object.entries(scale[mode].tokens).filter(([token]) => !fixed.includes(token));
      expect(palette).toEqual(Object.fromEntries(generated));
      for (const token of Object.keys(palette)) expect(themeTokens[mode]).toHaveProperty(token);
    }
    expect(systemLightPalette).toEqual(lightPalette);
    const properties = new Set<string>();
    parse(css).walkDecls(declaration => { properties.add(declaration.prop); });
    expect([...properties].sort()).toEqual(Object.keys(darkPalette).sort());
    expect(css).not.toContain("--qr-");
  });

  it("rejects a palette value replaced after generation", () => {
    const scale = brandScale("#abc");
    const tampered = { ...scale, dark: { ...scale.dark, tokens: { ...scale.dark.tokens, "--amber": "#fff;}</style><script>" } } };
    expect(() => brandCss(tampered)).toThrow(BrandColorError);
  });

  /* AskOne's own hover is the colour the former `filter: brightness(1.08)` painted on #FFB338
     (coordinator, 2026-12-07): the generator's 0.06 step loses chroma out of gamut and turned it
     a pale peach. Generated brands still take the step; the label floor holds for both. */
  it("keeps AskOne's own hover at the former brightness(1.08) colour in every palette", () => {
    const { dark, light } = themeTokens;
    expect(dark["--amber-hover"]).toBe("#FFC13C");
    expect(light["--amber-hover"]).toBe(dark["--amber-hover"]);
    expect(systemLightPalette["--amber-hover"]).toBe(dark["--amber-hover"]);
  });
});
