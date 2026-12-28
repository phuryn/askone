"use client";

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Check, Clock, Square } from "lucide-react";
import { Btn, By, Chip, Cluster, Icon, Lamp, MonoAction, PanelNote, QuestionAgeText, Stack } from "@/components/kit";
import { discussionFields } from "@/lib/room-discussion";
import { anchorTimer, countdown, minuteHint, remainingMs, timerCounts, timeUntil,
  type TimedQuestion, type TimerAnchor, type TimerVote } from "@/lib/question-timer";

/** Keep elapsed time on the monotonic clock. Re-anchor on fresh snapshots,
 * but never let a cached poll or a slower response extend the same deadline.
 * Schedule the zero transition even if the room stops polling. */
export function useTimerSeconds(timer?: TimedQuestion, precision: "second" | "minute" | "expiry" = "second") {
  const anchor = useRef<TimerAnchor | null>(null);
  const [tick, setTick] = useState<{ key: string; seconds: number }>();
  const key = timer && timer.roundId + ":" + timer.endsAt;
  const initial = timer ? remainingMs(timer) : 0;
  useEffect(() => {
    if (!key || !initial) {
      anchor.current = null;
      return;
    }
    const sample = anchorTimer(key, initial, performance.now(), anchor.current);
    anchor.current = sample;
    let timeout: ReturnType<typeof setTimeout>;
    function update() {
      clearTimeout(timeout);
      const ms = timeUntil(sample.due, performance.now());
      const seconds = Math.ceil(ms / 1000);
      setTick({ key: sample.key, seconds });
      if (ms === 0) return;
      const next = precision === "expiry" ? 0 : precision === "minute"
        ? Math.max(0, Math.floor(seconds / 60) * 60 - 1) : seconds - 1;
      timeout = setTimeout(update, Math.ceil(ms - next * 1000));
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", update);
    };
  }, [key, initial, precision]);
  return !initial ? 0 : tick && tick.key === key ? tick.seconds : Math.ceil(initial / 1000);
}

export function PhoneTimer({ seconds }: { seconds: number }) {
  return <><Chip tone="live"><Lamp state="live" />{seconds > 0 ? "Now" : "Time's up"}</Chip>
    {seconds > 0 && <QuestionAgeText>{minuteHint(seconds)}</QuestionAgeText>}</>;
}

export function TimerBallot({ timer, vote, busy, onVote }: {
  timer: TimedQuestion; vote?: TimerVote | null; busy: boolean; onVote: (keepGoing: boolean) => void;
}) {
  const choice = vote?.roundId === timer.roundId ? vote.keepGoing : undefined;
  return <Stack gap="var(--s-3)">
    {/* The tag above already reads Time's up; the status keeps it for screen readers. */}
    <span role="status">{choice === undefined
      ? <><span className="visually-hidden">Time's up. </span>Keep going?</>
      : choice ? "You said keep going." : "You said move on."}</span>
    <Cluster gap="var(--s-2)" label="Keep going or move on">
      {[true, false].map(keep => <Btn key={String(keep)} type="button" variant="ghost" size="sm" tap
        aria-pressed={choice === keep} aria-disabled={busy || undefined}
        onClick={() => { if (!busy && choice !== keep) onVote(keep); }}>
        {choice === keep && <Icon glyph={Check} size={14} />}{keep ? "Keep going" : "Move on"}
      </Btn>)}
    </Cluster>
    {choice !== undefined && <PanelNote>So far: {timerCounts(timer).tally}. You can change your vote until the host decides.</PanelNote>}
  </Stack>;
}

/** Inert product picture. No room, participant or timer request. */
export function TimerBallotExample() {
  return <TimerBallot timer={{ state: "expired", roundId: "example", questionId: "topic",
    endsAt: 0, readAt: 0, keepGoing: 0, moveOn: 0 }} busy={false} onVote={() => {}} />;
}

export function TimerMarker({ timer, wall, children }: { timer: TimedQuestion; wall?: boolean; children?: ReactNode }) {
  const seconds = useTimerSeconds(timer);
  if (!seconds) return <Cluster as="span" label="Discussion time" gap="var(--s-4)">
    <Chip wall={wall} tone="live"><Lamp state="live" />Time's up</Chip>
    <By>{timerCounts(timer).tally} · Vote on your phone or laptop.</By>
    {children}
  </Cluster>;
  return <Chip wall={wall} tone="live"><Lamp state="live" />
    {wall ? <><span>Now ·</span><span className="chip__countdown">{countdown(seconds)}</span></>
      : <span>Now · <QuestionAgeText>{countdown(seconds)} left</QuestionAgeText></span>}
  </Chip>;
}

type TimerClick = (event: MouseEvent<HTMLButtonElement>) => void;

export function TimerStart({ minutes, wall, disabled, onClick }: {
  minutes: number; wall?: boolean; disabled?: boolean; onClick?: TimerClick;
}) {
  return <Btn type="button" variant="primary" size={wall ? undefined : "sm"} tap disabled={disabled} onClick={onClick}>
    <Icon glyph={Clock} size={wall ? 16 : 12} />Start {minutes} min
  </Btn>;
}

export function TimerStarts({ minutes, next, disabled, onStart }: {
  minutes: number; next: boolean; disabled?: boolean; onStart: (minutes: number, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  return discussionFields.question_minutes.values
    .filter(n => n !== minutes || !next)
    .sort((a, b) => Number(b === minutes) - Number(a === minutes))
    .map(n => <MonoAction key={n} type="button" btn disabled={disabled} onClick={event => onStart(n, event)}>
      {n === minutes ? "Start this one instead" : `Start with ${n} min`}
    </MonoAction>);
}

export function TimerTools({ wall, disabled, onAdd, onStop }: {
  wall?: boolean; disabled?: boolean; onAdd: TimerClick; onStop: TimerClick;
}) {
  const className = wall ? "mono-action--wall" : undefined;
  return <>
    <MonoAction type="button" btn className={className} disabled={disabled} onClick={onAdd}>+1 min</MonoAction>
    <MonoAction type="button" btn className={className} disabled={disabled} onClick={onStop}>
      <Icon glyph={Square} size={wall ? 16 : 12} />Stop
    </MonoAction>
  </>;
}

export function TimerDecision({ timer, minutes, wall, disabled, onKeep, onMove }: {
  timer: TimedQuestion; minutes: number; wall?: boolean; disabled?: boolean; onKeep: TimerClick; onMove: TimerClick;
}) {
  const counts = timerCounts(timer);
  const size = wall ? undefined : "sm";
  return <Cluster as="span" gap="var(--s-2)">
    <Btn type="button" tap size={size} disabled={disabled} variant={counts.keepGoing > counts.moveOn ? "primary" : "ghost"}
      onClick={onKeep}>Keep going: +{Math.ceil(minutes / 2)} min</Btn>
    <Btn type="button" tap size={size} disabled={disabled} variant={counts.moveOn > counts.keepGoing ? "primary" : "ghost"}
      onClick={onMove}><Icon glyph={Check} size={wall ? 16 : 12} /> Move on</Btn>
  </Cluster>;
}
