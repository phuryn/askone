"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { saveWorkspaceLogo, type LogoState } from "@/app/logo-actions";
import { attempt } from "@/lib/action-call";
import { ORGANIZATION_FIELD } from "@/lib/organization-binding";
import { Btn, Cluster, FieldError, PanelNote, Stack } from "@/components/kit";
import { RoomLogo } from "@/components/kit/RoomBrand";

export function WorkspaceLogo({ organization, logoKey, branding, onLogoChange }: {
  organization: string; logoKey: string | null; branding: boolean; onLogoChange: (key: string | null) => void;
}) {
  const [boundOrganization] = useState(organization);
  const [state, setState] = useState<LogoState>({});
  const [pending, start] = useTransition();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!file) { setPreview(undefined); return; }
    setPreview(undefined);
    let active = true;
    const reader = new FileReader();
    reader.addEventListener("load", () => {
      if (active && typeof reader.result === "string") setPreview(reader.result);
    });
    reader.readAsDataURL(file);
    return () => {
      active = false;
      if (reader.readyState === FileReader.LOADING) reader.abort();
    };
  }, [file]);
  return <form action={form => start(async () => {
    form.set(ORGANIZATION_FIELD, boundOrganization);
    if (form.get("intent") !== "remove") {
      if (!file) return;
      // React resets native file inputs when a form action resolves, including
      // refusals. Keep the selected File available for a retry after an error.
      form.set("logo", file);
    }
    const result = await attempt(() => saveWorkspaceLogo({}, form));
    setState(result);
    if ("saved" in result && result.saved) {
      if ("logoKey" in result) onLogoChange(result.logoKey ?? null);
      setFile(null);
      if (input.current) input.current.value = "";
    }
  })} className="logo-settings">
    <input type="hidden" name={ORGANIZATION_FIELD} value={boundOrganization} />
    <Stack gap="var(--s-4)">
    <PanelNote>{branding ? "Add a logo to show it above the room’s name on phones and on the wall."
      : "Save a logo for your preview and for rooms you open with Premium."}</PanelNote>
    {logoKey && <RoomLogo logoKey={logoKey} />}
    <PanelNote>PNG, JPEG or WebP, up to 256 KB and 1024 pixels. Choose a logo that reads on light and dark screens.</PanelNote>
    <input ref={input} type="file" name="logo" aria-label="Choose logo" hidden
      accept="image/png,image/jpeg,image/webp" disabled={pending} onChange={event => {
        setFile(event.target.files?.[0] ?? null); setState({});
      }} />
    <Cluster gap="var(--s-2)">
      <Btn type="button" variant="ghost" size="sm" tap disabled={pending} onClick={() => input.current?.click()}
        aria-label={logoKey ? "Replace logo" : "Choose logo"}>{logoKey ? "Replace" : "Choose"}</Btn>
      <Btn type="submit" name="intent" value="upload" variant="ghost" size="sm" tap
        disabled={pending || !file} aria-label="Upload logo">Upload</Btn>
      {logoKey && <Btn type="submit" name="intent" value="remove" variant="ghost" size="sm" tap
        disabled={pending} aria-label="Remove logo">Remove</Btn>}
    </Cluster>
    {file && <PanelNote>{file.name}</PanelNote>}
    {preview && <span className="room-brand">
      {/* Local preview only; the saved organization logo stays above. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={preview} alt="Selected logo preview" />
    </span>}
    {state.error && <FieldError>{state.error}</FieldError>}
    {state.saved && <PanelNote>Logo settings saved.</PanelNote>}
    </Stack>
  </form>;
}
