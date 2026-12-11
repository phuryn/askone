import { headers } from "next/headers";
import { brandCss, type BrandScale } from "@/lib/brand-scale";

/** Render after the global stylesheet. Keep it in the page subtree so React
 * removes the previous palette when leaving the room or organization page. */
export async function RoomBrandStyle({ brand }: { brand?: BrandScale | null }) {
  if (!brand) return null;
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return <style nonce={nonce} data-room-brand="">{brandCss(brand)}</style>;
}
