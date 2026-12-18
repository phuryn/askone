"use client";

import { useOptimistic, useState, useTransition } from "react";
import { updateRoomAnswersByEmail } from "@/app/actions";
import { FieldError, Label, PanelPane, Stack } from "@/components/kit";
import { attempt } from "@/lib/action-call";
import { ANSWER_EMAIL, HOST_PRIVACY } from "@/lib/room-copy";
import { AnswersByEmailCheck } from "./AnswerEmailControls";
import { AnswerGuideLink } from "./FollowPrivacy";

export function RoomAnswersByEmail({ code, enabled, canManage }: {
  code: string; enabled: boolean; canManage: boolean;
}) {
  const [checked, setChecked] = useOptimistic(enabled);
  const [pending, startSaving] = useTransition();
  const [error, setError] = useState<string>();
  if (!canManage) return <PanelPane divided><Stack>
    <Label>{ANSWER_EMAIL.setting}</Label>
    <span>{enabled ? "On" : "Off"}</span>
    <span className="field__hint">{HOST_PRIVACY} <AnswerGuideLink /></span>
  </Stack></PanelPane>;

  return <PanelPane divided>
    <AnswersByEmailCheck immediate checked={checked} disabled={pending} onChange={next => {
      setError(undefined);
      startSaving(async () => {
        setChecked(next);
        const result = await attempt(() => updateRoomAnswersByEmail(code, next));
        if ("error" in result) setError(result.error);
      });
    }} />
    {pending && <span role="status" className="field__hint">Saving…</span>}
    {error && <span role="alert"><FieldError>{error}</FieldError></span>}
  </PanelPane>;
}
