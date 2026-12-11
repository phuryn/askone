"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { saveBranding, type BrandSaveState } from "@/app/branding-actions";
import { BrandSwatch } from "@/components/kit/BrandSwatch";
import { Btn, Choice, Choices, Cluster, FieldError, FieldGroup, FieldLine, Panel, PanelCount, PanelHead, PanelNote, PanelPane, PanelTitle, Stack } from "@/components/kit";
import { attempt } from "@/lib/action-call";
import { BRAND_PRESETS, BRAND_SCHEMES, BrandColorError, resolveBrandScale, type BrandScale, type BrandScheme } from "@/lib/brand-scale";
import { BRAND_OPTIONS, brandCallout, brandChoiceLabel, brandColorField, type BrandChoice } from "@/lib/branding";
import { logoColors } from "@/lib/logo-colors";
import { ORGANIZATION_FIELD } from "@/lib/organization-binding";
import { BrandPreview } from "./BrandPreview";
import { WorkspaceLogo } from "./WorkspaceLogo";

type Props = {
  organization: string;
  branding: boolean;
  canBilling: boolean;
  saved: BrandChoice;
  savedDate: { iso: string; label: string } | null;
  initialLogo: string | null;
  active: number;
  unstamped: number;
  hadBrandedRooms: boolean;
  newestOpenRoomCode: string | null;
};

const HEX_ERROR = new BrandColorError().message;
const DEFAULT_HEX_FIELD = brandColorField(BRAND_PRESETS.lake);
const FILL_ADJUSTMENT_COPY = {
  exact: ", your colour exactly.",
  label: " so the button label stays readable.",
  ground: " so the button stands out from the page.",
  both: " so the button stands out from the page and its label stays readable.",
} as const;

export function Branding({ organization, branding, canBilling, saved, savedDate, initialLogo, active, unstamped, hadBrandedRooms, newestOpenRoomCode }: Props) {
  const [boundOrganization] = useState(organization);
  const [scheme, setScheme] = useState(saved.scheme);
  const [customHex, setCustomHex] = useState(() => saved.color ? brandColorField(saved.color) : null);
  const [logo, setLogo] = useState(initialLogo);
  const [sample, setSample] = useState<{ logo: string; colors: string[] }>();
  const [result, submit, pending] = useActionState<BrandSaveState, FormData>(
    (previous, form) => {
      form.set(ORGANIZATION_FIELD, boundOrganization);
      return attempt(() => saveBranding(previous, form));
    }, {},
  );
  const hex = customHex ?? DEFAULT_HEX_FIELD;
  const customSample = saved.color ?? customHex?.color;
  const invalid = scheme === "custom" && hex.color === null;
  const chosen = invalid ? null : { scheme, color: scheme === "custom" ? hex.color : null };
  const previewColor = scheme === "custom" ? hex.picker : null;
  const scale = useMemo(() => resolveBrandScale(scheme, previewColor), [scheme, previewColor]);
  const status = brandCallout(branding, hadBrandedRooms, saved, chosen, unstamped);
  const hasRooms = hadBrandedRooms || unstamped > 0;
  const hasPendingRooms = branding && unstamped > 0;
  const canUpgrade = !branding && canBilling;
  const swatches = sample?.logo === logo ? sample.colors : [];
  const currentLabel = saved.color ?? brandChoiceLabel(saved.scheme);
  const previewLabel = previewColor?.toUpperCase() ?? brandChoiceLabel(scheme);
  const previewUnsaved = chosen?.scheme !== saved.scheme || chosen.color !== saved.color;

  useEffect(() => {
    if (!logo) return;
    const image = new Image();
    image.onload = () => {
      try { setSample({ logo, colors: logoColors(image) }); } catch { setSample({ logo, colors: [] }); }
    };
    image.src = `/logos/${logo}`;
    return () => { image.onload = null; };
  }, [logo]);

  function chooseHex(value: string) {
    setCustomHex(previous => brandColorField(value, previous?.picker));
  }

  return <>
    <Panel labelledBy="brand-plan">
      <PanelHead><PanelTitle id="brand-plan">
        {status === "free" ? "Premium feature." : status === "downgraded" ? "Saved, not applied."
          : status === "unsaved" ? (savedDate ? `${currentLabel} is saved.` : "Previewing a change.")
          : status === "pending" ? "Not on every room yet." : "Applied."}
      </PanelTitle></PanelHead>
      <PanelPane>
        <Stack gap="var(--s-3)">
          {status === "free" && <PanelNote>Choose and preview as much as you like. Your organization pages and rooms you open on Free show AskOne’s look. After you upgrade, your organization pages and rooms you open use your saved choice.</PanelNote>}
          {status === "downgraded" && <>
            <PanelNote>Your organization pages and rooms you open now show AskOne’s look. We’ll keep your colours and logo for your next upgrade.</PanelNote>
            <PanelNote>{active === 0 ? "No open or upcoming rooms still show the old look."
              : active === 1 ? "1 open or upcoming room keeps your branding until it is next opened, or until you keep a choice below."
              : `${active} open or upcoming rooms keep your branding until each is next opened, or until you keep a choice below.`}</PanelNote>
          </>}
          {status === "applied" && <PanelNote>Your organization pages use {currentLabel}.
            {hasRooms ? ` Your rooms use ${currentLabel}${logo ? " and your logo" : ""}.`
              : " Your branding is ready for future rooms."}</PanelNote>}
          {hasPendingRooms && <PanelNote>{unstamped === 1 ? "1 room still shows" : `${unstamped} rooms still show`} AskOne’s look.
            {status === "pending" && " Save to apply your branding to every room."}</PanelNote>}
          {status === "unsaved" && <PanelNote>{invalid ? "Enter a valid colour before saving."
            : `Save to switch to ${previewLabel} on your organization pages${hasRooms ? " and in your rooms" : ""}.`}</PanelNote>}
        </Stack>
      </PanelPane>
    </Panel>
    <div className="branding-layout">
      <Panel labelledBy="brand-colours">
        <PanelHead><PanelTitle id="brand-colours">Colours</PanelTitle></PanelHead>
        <PanelPane>
          <form action={submit}>
            <Stack gap="var(--s-5)">
              <input type="hidden" name={ORGANIZATION_FIELD} value={boundOrganization} />
              <input type="hidden" name="scheme" value={scheme} />
              <Choices label="Colour scheme">
                {BRAND_SCHEMES.map(option => <Choice key={option} selected={scheme === option}
                  title={BRAND_OPTIONS[option].name} hint={BRAND_OPTIONS[option].description}
                  badge={savedDate && option === saved.scheme ? "Saved" : undefined}
                  sample={option === "custom"
                    ? customSample && <BrandSwatch color={customSample} />
                    : <BrandSwatch color={option === "askone" ? undefined : BRAND_PRESETS[option]} />}
                  onClick={() => setScheme(option)} disabled={pending} />)}
              </Choices>
              {scheme === "custom" && <Stack gap="var(--s-4)">
                <Cluster className="brand-colour-fields">
                  <FieldGroup label="Hex colour">
                    <FieldLine name="color" value={hex.field} onChange={event => chooseHex(event.target.value)} disabled={pending}
                      spellCheck={false} autoComplete="off" aria-invalid={invalid} aria-describedby={invalid ? "brand-hex-error" : undefined} />
                  </FieldGroup>
                  <FieldGroup label="Colour picker">
                    <input className="brand-colour-input" type="color" value={hex.picker} onChange={event => chooseHex(event.target.value.toUpperCase())} disabled={pending} />
                  </FieldGroup>
                </Cluster>
                {invalid && <div id="brand-hex-error"><FieldError>{HEX_ERROR}</FieldError></div>}
                {swatches.length > 0 && <Cluster>
                  <PanelNote>Or pick from your logo</PanelNote>
                  {swatches.map(color => <Btn key={color} type="button" variant="ghost" tap disabled={pending}
                    aria-label={`Use ${color} from your logo`} onClick={() => chooseHex(color)}><BrandSwatch color={color} />{color}</Btn>)}
                </Cluster>}
                {!invalid && scale && <ColourReadout scale={scale} />}
              </Stack>}
              <Cluster>
                <Btn type="submit" variant={canUpgrade ? "ghost" : "primary"} tap disabled={pending || invalid}>
                  {branding ? "Save" : "Keep this choice"}
                </Btn>
                {canUpgrade && <Btn href="/pricing" variant="primary" tap>Upgrade to apply</Btn>}
              </Cluster>
              <div role="status">
                <Stack gap="var(--s-2)">
                  {savedDate && <PanelNote>Last saved <time dateTime={savedDate.iso}>{savedDate.label}</time></PanelNote>}
                  {result.error && <FieldError>{result.error}</FieldError>}
                  {/* No count: the SQL's count is of stamps changed, and a switch
                      from Lake to Grape repaints rooms whose stamp stays (round
                      of the coordinator's read, `2026-12-07`). */}
                  {result.updated !== undefined && (result.applied
                    ? status === "applied" && <>
                      <PanelNote>{hasRooms
                        ? "Saved. Your branding is live now on all your rooms. Your audience sees it on phones, on the wall, and in the Zoom and Google Meet audience panels."
                        : "Saved."} Your organization pages use {currentLabel}.</PanelNote>
                      {newestOpenRoomCode && <Cluster>
                        <Btn href={`/r/${newestOpenRoomCode}`} fullLoad target="_blank" rel="noopener noreferrer" variant="ghost" tap>
                          See your room (opens in a new tab)
                        </Btn>
                      </Cluster>}
                    </>
                    : <PanelNote>Choice saved. After you upgrade, your organization pages and rooms you open use it.</PanelNote>)}
                </Stack>
              </div>
            </Stack>
          </form>
        </PanelPane>
      </Panel>
      <Panel labelledBy="brand-preview">
        <PanelHead>
          <PanelTitle id="brand-preview">Audience preview</PanelTitle>
          <PanelCount>{previewLabel}{previewUnsaved && " · Unsaved"}</PanelCount>
        </PanelHead>
        <PanelPane>
          <Stack gap="var(--s-4)">
            <PanelNote>Participants keep their own light or dark choice. The wall is always dark.</PanelNote>
            <BrandPreview scale={scale} logoKey={logo} />
          </Stack>
        </PanelPane>
      </Panel>
      <Panel labelledBy="brand-logo">
        <PanelHead><PanelTitle id="brand-logo">Logo</PanelTitle></PanelHead>
        <PanelPane><WorkspaceLogo organization={boundOrganization} logoKey={logo} branding={branding} onLogoChange={setLogo} /></PanelPane>
      </Panel>
    </div>
  </>;
}

function ColourReadout({ scale }: { scale: BrandScale }) {
  return <Stack gap="var(--s-2)">
    {(["dark", "light"] as const).map(mode => {
      const { tokens, fillAdjustment, checks } = scale[mode];
      return <PanelNote key={mode}>
        {mode === "dark" ? "Dark screens and the wall use" : "Light screens use"}{" "}
        <strong>{tokens["--amber"]}</strong>{FILL_ADJUSTMENT_COPY[fillAdjustment]}{" "}
        The button label is {tokens["--amber-ink"] === "#FFFFFF" ? "white" : "near-black"} ({checks["label on fill"]}:1 contrast).
      </PanelNote>;
    })}
    {scale.warnings.map(warning => <PanelNote key={warning}>{warning.startsWith("no hue")
      ? "This colour is grey. The live label and ring still show when a room is live."
      : warning.includes("(rose)") ? "This colour is close to the rose used for errors."
      : "This colour is close to the mint used for answered questions."}</PanelNote>)}
  </Stack>;
}
