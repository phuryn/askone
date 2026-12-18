"use client";
import { useState, useTransition } from "react";
import { retryCloseEmail } from "@/app/email-actions";
import { attempt } from "@/lib/action-call";
import { CLOSE_COPY } from "@/lib/room-copy";
import { Btn, Cluster, Label } from "@/components/kit";

export function CloseEmailStatus({ code, sent, configured, canRetry }: { code: string; sent: boolean; configured: boolean; canRetry: boolean }) {
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  if (!configured) return null;
  return <Cluster>
    <Label>{sent ? CLOSE_COPY.sent : "Email delivery of the host’s CSV copy of the Q&A is unconfirmed."}</Label>
    {!sent && canRetry && <Btn variant="ghost" size="sm" disabled={pending} onClick={() => start(async () => {
      const result = await attempt(() => retryCloseEmail(code));
      setMessage("error" in result ? result.error : result.message);
    })}>{pending ? "Emailing my CSV copy…" : "Retry emailing my CSV copy"}</Btn>}
    {!sent && message && <span role="status">{message}</span>}
  </Cluster>;
}
