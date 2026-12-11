/// <reference types="vite/client" />

import { join } from "node:path";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

// The filesystem adapter returns synthetic bytes here: this pins disk-only,
// cached loading and font registration. The e2e specs fetch the real images.
const mocks = vi.hoisted(() => ({
  readFile: vi.fn(async (_path: string) => Buffer.from("font fixture")),
  imageResponse: vi.fn(class {
    constructor(_drawing: ReactNode, _options: { fonts?: unknown }) {}
  }),
}));
vi.mock("server-only", () => ({}));
vi.mock("node:fs/promises", () => ({ readFile: mocks.readFile }));
vi.mock("next/og", () => ({ ImageResponse: mocks.imageResponse }));
import { imageFonts } from "@/lib/image-fonts";

it("loads static WOFF fonts once from installed packages, without request-time network", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Images may not download fonts"));
  try {
    const first = imageFonts();
    expect(imageFonts()).toBe(first);
    const fonts = await first;
    expect(fonts.map(({ name, weight, style }) => ({ name, weight, style }))).toEqual([
      { name: "Bricolage Grotesque", weight: 600, style: "normal" },
      { name: "Bricolage Grotesque", weight: 700, style: "normal" },
      { name: "Figtree", weight: 400, style: "normal" },
      { name: "Figtree", weight: 500, style: "normal" },
    ]);
    expect(mocks.readFile.mock.calls.map(call => String(call[0]))).toEqual([
      join(process.cwd(), "node_modules/@fontsource/bricolage-grotesque/files/bricolage-grotesque-latin-600-normal.woff"),
      join(process.cwd(), "node_modules/@fontsource/bricolage-grotesque/files/bricolage-grotesque-latin-700-normal.woff"),
      join(process.cwd(), "node_modules/@fontsource/figtree/files/figtree-latin-400-normal.woff"),
      join(process.cwd(), "node_modules/@fontsource/figtree/files/figtree-latin-500-normal.woff"),
    ]);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

const imageRoutes = import.meta.glob(
  "../../src/app/**/{opengraph-image,twitter-image,apple-icon,apple-icon[0-9]*,icon,icon[0-9]*}.{ts,tsx,js,jsx}",
) as Record<string, () => Promise<{ default: () => Promise<unknown> }>>;

it.each(Object.entries(imageRoutes))("%s draws using the local font contract", async (path, loadRoute) => {
  const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Images may not use the network"));
  mocks.imageResponse.mockClear();
  try {
    const { default: Image } = await loadRoute();
    await Image();
    const [drawing, options] = mocks.imageResponse.mock.lastCall ?? [];
    expect(options?.fonts).toBe(await imageFonts());
    expect(fetch).not.toHaveBeenCalled();

    const markup = renderToStaticMarkup(drawing);
    expect(markup).not.toMatch(/text-transform:\s*uppercase/);
    if (/(?:opengraph|twitter)-image\./.test(path)) {
      expect(markup).toContain("font-family:Figtree");
      expect(markup).toContain("font-family:Bricolage Grotesque");
    }
  } finally {
    fetch.mockRestore();
  }
});
