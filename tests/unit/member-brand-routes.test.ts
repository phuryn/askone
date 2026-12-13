import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("keeps the palette in member pages and the existing stamped room pages", () => {
  const app = fileURLToPath(new URL("../../src/app/", import.meta.url));
  const presenter = readFileSync(fileURLToPath(new URL("../../src/components/screens/PresenterScreen.tsx", import.meta.url)), "utf8");
  const screens = new URL("../../src/components/screens/", import.meta.url);
  const liveBrand = readFileSync(new URL("LiveRoomBrand.tsx", screens), "utf8");
  expect(liveBrand).toContain('<style nonce={nonce} data-room-brand="">{brandCss(brand)}</style>');
  const branded = readdirSync(app, { recursive: true, encoding: "utf8" })
    .filter(path => /(?:^|[/\\])(?:page|layout|template)\.tsx$/.test(path))
    .flatMap(path => {
      const source = readFileSync(join(app, path), "utf8");
      if (!/\b(?:RoomBrandStyle|memberBrand|roomBrandViewport)\b/.test(source)) return [];
      // The presenter's wall polls JSON instead of re-rendering on the server,
      // so its client screen writes the same nonce'd palette style.
      const route = path.replaceAll("\\", "/");
      if (route === "rooms/[code]/present/page.tsx") {
        expect(source).toContain("<PresenterScreen");
        expect(presenter).toContain("brandCss(view.room.brand)");
        expect(presenter).toContain("data-room-brand");
      } else if (route.startsWith("r/") || route.startsWith("embed/")) {
        const wall = route.includes("/projector/") || route.includes("/stage/");
        const component = wall ? "LiveProjector" : "RoomPage";
        expect(source).toContain(`<${component}`);
        expect(readFileSync(new URL(`${component}.tsx`, screens), "utf8")).toContain("<LiveRoomBrand");
      } else expect(source).toContain("<RoomBrandStyle");
      expect(source).toContain("roomBrandViewport(");
      return [route];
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
