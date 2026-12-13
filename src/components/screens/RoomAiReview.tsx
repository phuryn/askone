"use client";

import { useAuth } from "@clerk/nextjs";
import { useEffect } from "react";
import { advanceRoomAiReview } from "@/app/actions";
import { PanelNote, PanelPane } from "@/components/kit";
import { actionsInFlight } from "@/lib/action-call";
import { aiReviewCopy, type AiReviewProgress } from "@/lib/moderation-copy";

const REVIEW_INTERVAL_MS = 3_000;
const IDLE_INTERVAL_MS = 15_000;
const MAX_RETRY_INTERVAL_MS = 60_000;

export function RoomAiReview({ code, progress }: { code: string; progress: AiReviewProgress }) {
  const { batch } = progress;
  const { getToken, isSignedIn } = useAuth();
  useEffect(() => {
    if (!isSignedIn) return;
    let active = true;
    let running = false;
    let sawEmpty = false;
    let interval = REVIEW_INTERVAL_MS;
    let timer: ReturnType<typeof setTimeout>;
    function schedule(delay: number) {
      if (!active) return;
      clearTimeout(timer);
      timer = setTimeout(review, delay);
    }
    function backOff() {
      interval = Math.min(Math.max(interval, IDLE_INTERVAL_MS) * 2, MAX_RETRY_INTERVAL_MS);
    }
    const memberActionHasPriority = () => document.visibilityState === "visible" && actionsInFlight();
    async function review() {
      running = true;
      try {
        if (memberActionHasPriority()) return;
        // A background wake can come after Clerk's ordinary refresh timer.
        // Use the SDK's cached token path to refresh the same session if needed.
        if (document.visibilityState === "hidden" && !await getToken()) return;
        if (!active || memberActionHasPriority()) return;
        const result = await advanceRoomAiReview(code, batch);
        if ("error" in result) {
          backOff();
          return;
        }
        // Give Undo one idle interval to restore an eligible question.
        if (result.outcome === "ended" || (result.outcome === "empty" && sawEmpty)) {
          stop();
          return;
        }
        sawEmpty = result.outcome === "empty";
        interval = result.outcome === "reviewed" || result.outcome === "blocklisted" ? REVIEW_INTERVAL_MS : IDLE_INTERVAL_MS;
      } catch {
        backOff();
      } finally {
        running = false;
        schedule(interval);
      }
    }
    function wakeOnReturn() {
      if (document.visibilityState === "visible" && !running && interval === REVIEW_INTERVAL_MS) schedule(0);
    }
    function stop() {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wakeOnReturn);
    }
    schedule(0);
    document.addEventListener("visibilitychange", wakeOnReturn);
    return stop;
  }, [batch, code, getToken, isSignedIn]);

  return <PanelPane><div role="status"><PanelNote>{aiReviewCopy(progress)}</PanelNote></div></PanelPane>;
}
