"use client";

import { useActionState, useState } from "react";
import { dismissBrandingBanner, type BrandDismissState } from "@/app/branding-actions";
import { Btn, Cluster, FieldError, Panel, PanelNote, PanelPane, PanelTitle, Stack } from "@/components/kit";
import { BrandSwatch } from "@/components/kit/BrandSwatch";
import { attempt } from "@/lib/action-call";
import { BRAND_PRESETS } from "@/lib/brand-scale";
import { PREMIUM_BRANDING_OFFER } from "@/lib/branding";
import { ORGANIZATION_FIELD } from "@/lib/organization-binding";

export function BrandBanner({ organization }: { organization: string }) {
  const [boundOrganization] = useState(organization);
  const [state, dismiss, pending] = useActionState<BrandDismissState, FormData>(
    (previous, form) => {
      form.set(ORGANIZATION_FIELD, boundOrganization);
      return attempt(() => dismissBrandingBanner(previous, form));
    }, {},
  );
  return <Panel labelledBy="brand-banner">
    <PanelPane>
      <div className="brand-promotion">
        <Stack gap="var(--s-2)">
          <PanelTitle id="brand-banner">Use your own branding</PanelTitle>
          <PanelNote>Premium gives you {PREMIUM_BRANDING_OFFER}. Preview them before you upgrade.</PanelNote>
        </Stack>
        <Cluster label="Lake, Lagoon and Grape samples">
          {Object.values(BRAND_PRESETS).map(color => <BrandSwatch key={color} color={color} />)}
        </Cluster>
        <form action={dismiss}>
          <input type="hidden" name={ORGANIZATION_FIELD} value={boundOrganization} />
          <Cluster>
            <Btn href="/rooms/branding" variant="ghost" tap>Try your branding</Btn>
            <Btn type="submit" variant="ghost" tap disabled={pending}>Not now</Btn>
          </Cluster>
          {state.error && <div role="status"><FieldError>{state.error}</FieldError></div>}
        </form>
      </div>
    </PanelPane>
  </Panel>;
}
