import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("keeps the palette in member pages and the existing stamped room pages", () => {
  const app = fileURLToPath(new URL("../../src/app/", import.meta.url));
  const presenter = readFileSync(fileURLToPath(new URL("../../src/components/screens/PresenterScreen.tsx", import.meta.url)), "utf8");
  const branded = readdirSync(app, { recursive: true, encoding: "utf8" })
    .filter(path => /(?:^|[/\\])(?:page|layout|template)\.tsx$/.test(path))
    .flatMap(path => {
      const source = readFileSync(join(app, path), "utf8");
      if (!/\b(?:RoomBrandStyle|memberBrand|roomBrandViewport)\b/.test(source)) return [];
      // The presenter's wall polls JSON instead of re-rendering on the server,
      // so its client screen writes the same nonce'd palette style.
      if (path.replaceAll("\\", "/") === "rooms/[code]/present/page.tsx") {
        expect(source).toContain("<PresenterScreen");
        expect(presenter).toContain("brandCss(view.room.brand)");
        expect(presenter).toContain("data-room-brand");
      } else expect(source).toContain("<RoomBrandStyle");
      expect(source).toContain("roomBrandViewport(");
      return [path.replaceAll("\\", "/")];
    })
    .sort();

  expect(branded).toEqual([
    "embed/[vendor]/page.tsx",
    "embed/[vendor]/stage/page.tsx",
    "r/[code]/page.tsx",
    "r/[code]/projector/page.tsx",
    "rooms/[code]/page.tsx",
    "rooms/[code]/present/page.tsx",
    "rooms/branding/page.tsx",
    "rooms/page.tsx",
  ]);
});
