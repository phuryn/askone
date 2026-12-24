import { Download } from "lucide-react";
import { Btn, Icon, Lander, LanderCta, LanderHead, LanderLede, LanderSection, LanderTitle, Stack } from "@/components/kit";
import { BrandAsset } from "@/components/kit/BrandAsset";
import { ReadingText } from "@/components/kit/Reading";
import { BRAND_ASSETS, BRAND_USAGE, LOGO_FILES, pngWidths, type readBrandFacts } from "@/lib/brand-facts";
import { PublicLayout } from "./PublicLayout";

export function BrandKit({ facts }: { facts: ReturnType<typeof readBrandFacts> }) {
  return <PublicLayout>
    <main>
      <Lander>
        <div>
          <LanderTitle>Brand kit</LanderTitle>
          <LanderLede>AskOne logos, app icon, colours and typefaces.</LanderLede>
          <LanderCta>
            <Btn href={LOGO_FILES.kit} fullLoad download="askone-brand-kit.zip" variant="primary" tap>
              <Icon glyph={Download} /> Download the brand kit (.zip)
            </Btn>
          </LanderCta>
        </div>
        <LanderSection>
          <LanderHead>Logo files</LanderHead>
          <div className="brand-assets">
            {BRAND_ASSETS.map(asset => <BrandAsset key={asset.base} {...asset} widths={pngWidths(asset.widths)} />)}
          </div>
          <ReadingText>
            <p>The ZIP contains all three SVGs, the PNG sizes listed above, and a README. {BRAND_USAGE[0]}</p>
          </ReadingText>
        </LanderSection>
        <LanderSection>
          <LanderHead>Colours and type</LanderHead>
          <dl className="brand-specs">
            <div><dt><i className="brand-specs__accent" /> Accent</dt><dd>{facts.lamp}</dd></div>
            <div><dt>Wordmark on light</dt><dd>{facts.ink}</dd></div>
            <div><dt>Wordmark on dark</dt><dd>{facts.inkDark}</dd></div>
            <div><dt>Display</dt><dd>{facts.displayFont}</dd></div>
            <div><dt>Body</dt><dd>{facts.bodyFont}</dd></div>
          </dl>
        </LanderSection>
        <ReadingText>
          <h2>Using the AskOne logo</h2>
          <Stack>{BRAND_USAGE.slice(1).map(rule => <p key={rule}>{rule}</p>)}</Stack>
          <p>In a desktop browser, right-click the AskOne logo on askone.org to open its download and copy menu.</p>
        </ReadingText>
      </Lander>
    </main>
  </PublicLayout>;
}
