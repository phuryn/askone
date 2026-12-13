import type { Metadata } from "next";
import { LanderSection } from "@/components/kit";
import { ReadingCallout, ReadingText } from "@/components/kit/Reading";
import { BrandPalettePreview } from "@/components/screens/BrandPalettePreview";
import { BrandPreview } from "@/components/screens/BrandPreview";
import { ProductPage } from "@/components/screens/ProductPage";
import { resolveBrandScale } from "@/lib/brand-scale";
import { BRAND_OPTIONS, PREMIUM_BRANDING_OFFER } from "@/lib/branding";
import { FREE, PREMIUM } from "@/lib/plan";

const title = "Custom branding";
const description = `Make the room look like yours. ${PREMIUM.planName} gives you ${PREMIUM_BRANDING_OFFER}.`;

export const metadata: Metadata = { title, description, alternates: { canonical: "/custom-branding" } };

export default function CustomBrandingPage() {
  return <ProductPage title={title} description={description}
    primary={{ href: "/pricing", label: "See pricing" }}
    supporting={[{ href: "/docs/branding", label: "Set up your branding" }]}
    hero={<BrandPreview scale={resolveBrandScale("grape")} logoKey={null} picture only="Light phone" />}>
    <LanderSection>
      <ReadingText>
        <h2>Try your colours on a room</h2>
        <p>Keep {BRAND_OPTIONS.askone.name}, choose {BRAND_OPTIONS.lake.name}, {BRAND_OPTIONS.lagoon.name} or {BRAND_OPTIONS.grape.name}, or start with your own colour. AskOne makes a light and dark palette from it. Try any choice on the examples below.</p>
      </ReadingText>
      <BrandPalettePreview />
    </LanderSection>

    <ReadingText>
      <h2>Put the same look on every room</h2>
      <p>On {PREMIUM.planName}, saving applies colours to your organization’s open, upcoming and closed rooms. The room page, projector wall, and Zoom and Google Meet audience panels use the new palette and your logo when you add one.</p>
      <p>Members get the colours on organization pages such as Rooms and the host console. Administrators manage the palette and can upload, replace or remove the audience logo from Branding.</p>
    </ReadingText>

    <ReadingText>
      <ReadingCallout kind="Note">
        <p>On {FREE.planName}, you can preview the palettes, upload a logo and keep a choice for later. When you upgrade, your organization pages and the rooms you open use the saved choice. Save on Branding to apply it to existing rooms too.</p>
      </ReadingCallout>
    </ReadingText>
  </ProductPage>;
}
