/* Renders AskOne's brand files into `public/brand/`: the logo for light and for
 * dark backgrounds, the mark, and a brand kit holding all three with PNGs.
 * The logo's menu (right-click the AskOne logo in either top bar) copies and
 * downloads them (`src/components/kit/LogoLink.tsx`).
 *
 * Nothing here is drawn by hand:
 * - the lockup's sizes are the share card's (`src/lib/brand-lockup.ts`);
 * - the wordmark is outlined from the Bricolage Grotesque 600 WOFF the share
 *   card renders with, kerning and letter-spacing included, so the file needs
 *   no font;
 * - the colours are the `--mark-*` tokens of each palette in
 *   `design/tokens.css`, the ones an organization's branding never repaints;
 * - the mark is `src/app/icon.svg`, the tab icon.
 *
 * Run `node scripts/brand.mjs` after changing any of those, and commit what it
 * writes. `tests/unit/brand-kit.test.ts` fails when the committed files no
 * longer match their sources. The zip is written stored (PNGs are compressed
 * already) with one fixed timestamp, so a rerun on the same sources writes the
 * same bytes. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { crc32 } from "node:zlib";
import opentype from "opentype.js";
import sharp from "sharp";
import { LOCKUP } from "../src/lib/brand-lockup.ts";
import { BRAND_ASSETS, brandReadme, readBrandFacts } from "../src/lib/brand-facts.ts";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root));

const facts = readBrandFacts(read("design/tokens.css").toString("utf8"));

/** The lockup as SVG: the lamp, then the outlined wordmark, the lamp centred
 *  on the word's line box as the share card's flex row centres it. */
export function lockupSvg(ink, lamp) {
  const woff = read("node_modules/@fontsource/bricolage-grotesque/files/bricolage-grotesque-latin-600-normal.woff");
  const font = opentype.parse(woff.buffer.slice(woff.byteOffset, woff.byteOffset + woff.byteLength));
  const scale = LOCKUP.fontSize / font.unitsPerEm;
  const baseline = font.ascender * scale;
  const glyphs = font.stringToGlyphs(LOCKUP.word);
  const word = new opentype.Path();
  let x = LOCKUP.lamp + LOCKUP.gap;
  glyphs.forEach((glyph, index) => {
    word.extend(glyph.getPath(x, baseline, LOCKUP.fontSize));
    const kerning = index + 1 < glyphs.length ? font.getKerningValue(glyph, glyphs[index + 1]) : 0;
    x += (glyph.advanceWidth + kerning) * scale + LOCKUP.letterSpacing;
  });
  const box = word.getBoundingBox();
  // The line box runs from the ascender (y = 0) down to the descender, which
  // opentype.js gives as a negative number.
  const lampY = (font.ascender - font.descender) / 2 * scale;
  const r = LOCKUP.lamp / 2;
  // One unit of air on every side, so no rasteriser clips an anti-aliased edge.
  const top = Math.floor(Math.min(box.y1, lampY - r)) - 1;
  const bottom = Math.ceil(Math.max(box.y2, lampY + r)) + 1;
  const right = Math.ceil(box.x2) + 1;
  const width = right + 1;
  const height = bottom - top;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 ${top} ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="AskOne">` +
    `<circle cx="${r}" cy="${round(lampY)}" r="${r}" fill="${lamp}"/>` +
    `<path fill="${ink}" d="${word.toPathData(2)}"/></svg>\n`;
}

const round = (value) => Math.round(value * 100) / 100;

/** A stored (uncompressed) zip with one fixed DOS timestamp, 2026-01-01 00:00. */
export function zip(entries) {
  const date = ((2026 - 1980) << 9) | (1 << 5) | 1;
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const path = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(path.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(path.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, path, data);
    centrals.push(central, path);
    offset += local.length + path.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

/** A transparent PNG `width` pixels wide, rasterised at that size rather than scaled up. */
async function png(svg, width) {
  const intrinsic = Number(svg.match(/viewBox="[-\d.]+ [-\d.]+ ([\d.]+)/)[1]);
  return sharp(Buffer.from(svg), { density: Math.ceil(72 * width / intrinsic) }).resize({ width }).png().toBuffer();
}

export function brandFiles() {
  // The tab icon, without the comment that explains it to this repository.
  const mark = read("src/app/icon.svg").toString("utf8").replace(/\s*<!--[\s\S]*?-->/g, "").replace(/\r\n/g, "\n");
  return {
    [`${BRAND_ASSETS[0].base}.svg`]: lockupSvg(facts.ink, facts.lamp),
    [`${BRAND_ASSETS[1].base}.svg`]: lockupSvg(facts.inkDark, facts.lampDark),
    [`${BRAND_ASSETS[2].base}.svg`]: mark,
  };
}

async function main() {
  const files = brandFiles();
  mkdirSync(new URL("public/brand/", root), { recursive: true });
  const entries = [];
  for (const { base, widths } of BRAND_ASSETS) {
    const name = `${base}.svg`;
    const svg = files[name];
    writeFileSync(new URL(`public/brand/${name}`, root), svg);
    entries.push([name, Buffer.from(svg)]);
    for (const width of widths) {
      entries.push([`${base}-${width}.png`, await png(svg, width)]);
    }
  }
  entries.push(["README.txt", Buffer.from(brandReadme(facts))]);
  writeFileSync(new URL("public/brand/askone-brand-kit.zip", root), zip(entries));
  console.log(`public/brand: ${Object.keys(files).join(", ")}, askone-brand-kit.zip (${entries.length} files)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
