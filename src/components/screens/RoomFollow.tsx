"use client";

import { useEffect, useRef, useState } from "react";
import { BellOff, Check } from "lucide-react";
import { Chip, Cluster, FeedInset, FieldError, Icon, MonoAction, Panel, PanelNote,
  PanelPane, PanelTitle, Stack } from "@/components/kit";
import { readFollowing, stopFollowing, type FollowState } from "@/lib/participant-call";
import type { RoomFollowMode } from "@/lib/rooms";
import { ANSWER_EMAIL, FOLLOW_DELIVERY } from "@/lib/room-copy";
import { FollowOffer } from "./AnswerEmailControls";
import { FollowPrivacy } from "./FollowPrivacy";

// Follow updates never replace the room snapshot, change sort, or remount the
// draft. A late GET cannot undo a more recent read or a confirmed Stop.
export function useRoomFollow(code: string, mode: RoomFollowMode = "off", open: boolean, asks: number) {
  const [state, setState] = useState<FollowState | "stopped">("hidden");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const sequence = useRef(0);
  const check = mode === "check" || (mode === "after-ask" && asks > 0);
  const reconcileStop = mode === "stop";
  useEffect(() => {
    if ((!check && !reconcileStop) || busy) return;
    let cancel: (() => void) | undefined;
    function refresh() {
      if (document.visibilityState !== "visible") return;
      cancel?.();
      const controller = new AbortController();
      const { signal } = controller;
      const timer = window.setTimeout(() => controller.abort(), 10_000);
      cancel = () => {
        window.clearTimeout(timer);
        controller.abort();
      };
      const id = ++sequence.current;
      void readFollowing(code, signal).then(next => {
        if (id !== sequence.current || signal.aborted) return;
        setState(reconcileStop && next !== "following" ? "stopped" : next);
        if (next !== "following") setFailed(false);
      }).catch(() => { /* Keep the last confirmed state until the next return or ask. */ })
        .finally(() => window.clearTimeout(timer));
    }
    if (check || failed) refresh();
    // A Stop in an email can also end a follow while offers are off.
    window.addEventListener("focus", refresh);
    function restored(event: PageTransitionEvent) {
      // A fresh load already knows the stop-only state from the server.
      if (event.persisted || check) refresh();
    }
    window.addEventListener("pageshow", restored);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      cancel?.();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", restored);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [code, check, reconcileStop, busy, open, asks, failed]);

  async function stop() {
    ++sequence.current;
    setBusy(true);
    setFailed(false);
    try {
      await stopFollowing(code);
      setState("stopped");
    } catch { setFailed(true); }
    // Returning to idle also reconciles a committed Stop whose response was lost.
    finally { setBusy(false); }
  }
  // A new server render (e.g. switching tabs) can disable offers while this
  // component stays mounted. Its stop-only decision supersedes any old offer.
  const following = mode === "stop" ? state !== "stopped" : check && state === "following";
  if (!following && !(check && open && state === "available")) return null;
  return <RoomFollow code={code} following={following} busy={busy} failed={failed} stop={stop} />;
}

export function RoomFollow({ code, following, busy, failed, stop }: {
  code: string; following: boolean; busy: boolean; failed: boolean; stop: () => void;
}) {
  return <FeedInset><Panel labelledBy="follow-title"><PanelPane><Stack gap="var(--s-3)">
    {following ? <>
      <Cluster><Chip tone="answered"><Icon glyph={Check} size={12} />Following</Chip></Cluster>
      <PanelTitle id="follow-title">You’re following your questions here</PanelTitle>
      <PanelNote>{FOLLOW_DELIVERY} Stopping here affects this room only.</PanelNote>
      <FollowPrivacy />
      <Cluster><MonoAction btn type="button" disabled={busy} onClick={stop}>
        <Icon glyph={BellOff} size={12} /> {ANSWER_EMAIL.stopRoom}
      </MonoAction></Cluster>
      {failed && <span role="alert"><FieldError>We couldn’t confirm the change. Try stopping again.</FieldError></span>}
    </> : <FollowOffer code={code} />}
  </Stack></PanelPane></Panel></FeedInset>;
}
