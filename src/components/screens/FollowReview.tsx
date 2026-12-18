"use client";

import { useState } from "react";
import { ArrowLeft, Check, MessageCircle, Plus } from "lucide-react";
import { Btn, Chip, Cluster, EmptyTitle, FieldError, FieldHint, Icon, Label, Page, Panel, PanelNote, PanelPane,
  PanelTitle, Screen, Stack } from "@/components/kit";
import type { FollowRoom } from "@/lib/follow";
import { ORGANIZATION_CLOSED_RETENTION_DAYS } from "@/lib/organization-retention";
import { ANSWER_EMAIL, FOLLOW_BATCH, FOLLOW_DELIVERY, ROOM_LABELS } from "@/lib/room-copy";
import { FollowPrivacy } from "./FollowPrivacy";

type Receipt = { room: FollowRoom; email: string };

export function FollowReview({ room, email, reviewer }: { room: FollowRoom; email: string | null; reviewer: string }) {
  const [receipt, setReceipt] = useState<Receipt>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/follow/confirm", {
        method: "POST", credentials: "same-origin", cache: "no-store", body: room.code, signal: AbortSignal.timeout(15_000),
        headers: { "X-Follow-Review": reviewer },
      });
      if (response.ok) setReceipt(await response.json());
      else if (response.status === 401) setError("Sign in again by reloading this page.");
      else if (response.status === 409) setError("You’re now signed in to a different account than this page shows. Reload this page to review it again.");
      else if (response.status === 422) setError("Verify your primary email address and try again.");
      else if (response.status === 429) setError("Please wait a minute and try again.");
      else throw new Error();
    } catch {
      setError(`We couldn’t confirm the result. Check for Following in the room. If it’s missing, choose ${ANSWER_EMAIL.follow} there again.`);
    } finally { setBusy(false); }
  }
  if (receipt) return <FollowSuccess {...receipt} />;
  return <Screen><Page narrow>
    <Panel labelledBy="review"><PanelPane><Stack gap="var(--s-4)">
      <Cluster><Chip><Icon glyph={MessageCircle} size={12} />{room.name}</Chip></Cluster>
      <EmptyTitle as="h1" id="review" small>Follow your questions?</EmptyTitle>
      {email ? <>
        <Stack gap="var(--s-1)"><Label>Verified email</Label><p>{email}</p></Stack>
        <p>Follow all your questions in this room, including ones you ask later. {FOLLOW_DELIVERY}</p>
        <PanelNote>Each email lists your answers from this room that haven’t been sent yet, including earlier replies. You can stop anytime.</PanelNote>
      </> : <PanelNote>Verify your primary email address in your AskOne account, then reload this page to continue.</PanelNote>}
      <FollowPrivacy explain />
      {error && <span role="alert"><FieldError>{error}</FieldError></span>}
      <Cluster>
        {email && <Btn variant="primary" tap disabled={busy} onClick={confirm}>{busy ? "Confirming…" : ANSWER_EMAIL.confirm}</Btn>}
        <Btn variant="ghost" tap href={`/r/${room.code}`} fullLoad>Cancel</Btn>
      </Cluster>
    </Stack></PanelPane></Panel>
  </Page></Screen>;
}

export function FollowSuccess({ room, email }: Receipt) {
  return <Screen><Page narrow>
    <Panel labelledBy="confirmed"><PanelPane><Stack gap="var(--s-4)">
      <Cluster><Chip tone="answered"><Icon glyph={Check} size={12} />Following</Chip></Cluster>
      <EmptyTitle as="h1" id="confirmed" small>You’re following your questions in {room.name}</EmptyTitle>
      <p role="status">{FOLLOW_DELIVERY} They’ll go to {email}.</p>
      <PanelNote>{FOLLOW_BATCH} You can open the room to see everyone’s answered questions.</PanelNote>
      <FollowPrivacy />
      <PanelNote>You can stop in the room or by email. Following ends when the room is deleted, normally {ORGANIZATION_CLOSED_RETENTION_DAYS} days after it closes.</PanelNote>
      <Cluster><Btn variant="primary" tap href={`/r/${room.code}`} fullLoad><Icon glyph={ArrowLeft} /> Back to the room</Btn></Cluster>
      <FieldHint>You can also close this tab and return to your original tab.</FieldHint>
    </Stack></PanelPane></Panel>
    {!room.branded && <Panel labelledBy="offer"><PanelPane><Stack gap="var(--s-4)">
      <PanelTitle id="offer">Run your own Q&amp;A for free</PanelTitle>
      <PanelNote>Your account is ready. People can ask and vote from their phones without signing up.</PanelNote>
      <Cluster><Btn variant="ghost" tap href="/rooms?new=1" fullLoad><Icon glyph={Plus} /> {ROOM_LABELS.newRoom}</Btn></Cluster>
    </Stack></PanelPane></Panel>}
  </Page></Screen>;
}
