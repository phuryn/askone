"use client";

import { useState, useTransition } from "react";
import { updateRoomName } from "@/app/actions";
import { attempt } from "@/lib/action-call";
import { MAX_ROOM_NAME } from "@/lib/limits";
import { Btn, Cluster, Field, FieldError, FieldGroup, FieldLine } from "@/components/kit";

export function PreparedRoomEditor({ code, name }: { code: string; name: string }) {
  const [draftName, setName] = useState(name);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  return <Field as="form" inline stacked aria-label="Upcoming room details"
    onChange={() => setSaved(false)}
    onSubmit={(event) => {
      event.preventDefault();
      setError(null);
      start(async () => {
        const result = await attempt(() => updateRoomName(code, draftName));
        if ("error" in result) setError(result.error);
        else setSaved(true);
      });
    }}
    input={
      <FieldGroup label="Room name"><FieldLine value={draftName} onChange={(e) => setName(e.target.value)}
        maxLength={MAX_ROOM_NAME} aria-label="Room name" disabled={pending} /></FieldGroup>
    }
    send={<Cluster><Btn variant="ghost" tap type="submit" disabled={pending}>{pending ? "Saving…" : "Save details"}</Btn>
      {saved && <span role="status">Saved</span>}</Cluster>}
    meta={error && <FieldError>{error}</FieldError>}
  />;
}
