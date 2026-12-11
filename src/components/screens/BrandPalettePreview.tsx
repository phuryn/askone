"use client";

import { useState } from "react";
import { FieldGroup, Stack, TabChoice, TabsChoice } from "@/components/kit";
import { BRAND_PRESETS, BRAND_SCHEMES, resolveBrandScale, type BrandScheme } from "@/lib/brand-scale";
import { BRAND_OPTIONS } from "@/lib/branding";
import { BrandPreview } from "./BrandPreview";

export function BrandPalettePreview() {
  const [scheme, setScheme] = useState<BrandScheme>("lagoon");
  const [colour, setColour] = useState<string>(BRAND_PRESETS.lake);
  return <Stack gap="var(--s-5)">
    <div className="brand-palette-picker">
      <TabsChoice label="Preview a colour scheme">
        {BRAND_SCHEMES.map(option => <TabChoice key={option} selected={scheme === option} onClick={() => setScheme(option)}>
          {BRAND_OPTIONS[option].name}
        </TabChoice>)}
      </TabsChoice>
      {scheme === "custom" && <FieldGroup label="Colour picker">
        <input className="brand-colour-input" type="color" value={colour} onChange={event => setColour(event.target.value)} />
      </FieldGroup>}
    </div>
    <BrandPreview scale={resolveBrandScale(scheme, colour)} logoKey={null} picture />
  </Stack>;
}
