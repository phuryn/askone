"use client";

import { useId, useOptimistic, useState, useTransition } from "react";
import { updateRoomDiscussionSetting } from "@/app/actions";
import { FieldError, FieldGroup, FieldHint, FieldSelect, Label, PanelPane, Stack } from "@/components/kit";
import { attempt } from "@/lib/action-call";
import { discussionFields, type DiscussionSetting, type DiscussionSettings } from "@/lib/room-discussion";

function option(setting: DiscussionSetting, value: number | null) {
  if (value === null) return discussionFields[setting].empty;
  return setting === "question_minutes" ? `${value} min` : String(value);
}

export function DiscussionField({ setting, value, disabled, onChange, immediate }: {
  setting: DiscussionSetting; value: string; disabled: boolean; onChange: (value: string) => void; immediate?: boolean;
}) {
  const id = useId();
  const field = discussionFields[setting];
  const detail = immediate || setting === "question_minutes";
  return <FieldGroup label={field.label} labelId={id}>
    <FieldSelect name={setting} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}
      aria-labelledby={id} aria-describedby={detail ? `${id}-hint ${id}-detail` : `${id}-hint`}>
      <option value="">{field.empty}</option>
      {field.values.map(n => <option key={n} value={n}>{option(setting, n)}</option>)}
    </FieldSelect>
    <FieldHint id={`${id}-hint`}>{field.hint}</FieldHint>
    {detail && <FieldHint id={`${id}-detail`}>{field.detail}</FieldHint>}
  </FieldGroup>;
}

type Props = { code: string; organization: string; canManage: boolean; settings: DiscussionSettings };

function SavedField({ code, organization, canManage, settings, setting }: Props & { setting: DiscussionSetting }) {
  const [value, choose] = useOptimistic(String(settings[setting] ?? ""));
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return <PanelPane divided>{canManage ? <>
    <DiscussionField setting={setting} value={value} disabled={pending} immediate onChange={next => {
      setError(undefined);
      start(async () => {
        choose(next);
        const result = await attempt(() => updateRoomDiscussionSetting(code, { organization, setting, value: next }));
        if ("error" in result) setError(result.error);
      });
    }} />
    {pending && <span role="status"><FieldHint>Saving…</FieldHint></span>}
    {error && <span role="alert"><FieldError>{error}</FieldError></span>}
  </> : <Stack>
    <Label>{discussionFields[setting].label}</Label>
    <span>{option(setting, settings[setting])}</span>
  </Stack>}</PanelPane>;
}

export function RoomDiscussion(props: Props) {
  return <>
    <SavedField {...props} setting="vote_limit" />
    <SavedField {...props} setting="question_minutes" />
  </>;
}
