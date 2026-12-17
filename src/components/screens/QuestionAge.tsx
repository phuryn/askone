"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Chip, QuestionAgeText } from "@/components/kit";
import { formatQuestionAge, type QuestionAgeKind } from "@/lib/question-age";

const Clock = createContext<number | null>(null);

/** Both initial renders leave the age blank. Only the labels subscribe to
 * the screen's clock, so a tick does not revisit ranking or row controls. */
export function QuestionAgeClock({ children }: { children: ReactNode }) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 5_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  return <Clock.Provider value={now}>{children}</Clock.Provider>;
}

export function QuestionAge({ at, kind = "asked" }: { at: string | null; kind?: QuestionAgeKind }) {
  const now = useContext(Clock);
  if (!at) return null;
  const age = now === null ? null : formatQuestionAge(at, now, kind);
  const byline = kind === "waiting" || kind === "answeredChip" || kind === "waitingByline";
  return <QuestionAgeText dateTime={at}>{age && (byline ? ` · ${age}` : age)}</QuestionAgeText>;
}

export function WaitingForYou({ at }: { at: string | null }) {
  return <Chip tone="live"><span>Waiting for you<QuestionAge at={at} kind="waiting" /></span></Chip>;
}

export function AnsweredQuestion({ at }: { at: string | null }) {
  return <Chip tone="answered"><span>Answered<QuestionAge at={at} kind="answeredChip" /></span></Chip>;
}
