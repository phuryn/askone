"use client";

import { Fragment, startTransition, useEffect, useMemo, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { useRoomFollow } from "./RoomFollow";
import { useRouter } from "next/navigation";
import { Check, CookieIcon, Hourglass, Pin, ShieldCheck, X } from "lucide-react";
import { QUESTION_CONTROLS } from "@/lib/question-controls";
import {
  By,
  Chip,
  Empty,
  EmptyBody,
  EmptyFine,
  EmptyTitle,
  Feed,
  FeedInset,
  Field,
  FieldError,
  FieldInput,
  FieldLine,
  FieldSend,
  FieldCount,
  FieldYou,
  Icon,
  Label,
  Panel,
  PanelNote,
  PanelPane,
  PanelTitle,
  QRow,
  RoomHead,
  RoomViews,
  Screen,
  Stack,
  TabLink,
  TabsNavigation,
  Vote,
} from "@/components/kit";
import { SurveyOffer } from "@/components/kit/RoomPromotions";
import { roomOfferEligible, type RoomOfferVariant } from "@/lib/room-offer";
import { PhoneTimer, TimerBallot, useTimerSeconds } from "./QuestionTimer";
import { answerSurvey, answerWordCloud, askQuestion, setDisplayName, setVote, setTimerVote, prepareEmbedParticipation,
  prepareParticipation, readParticipantRoom, readParticipantWaiting, type ParticipantResult } from "@/lib/participant-call";
import { mergeRoomFeed, mergeWaitingState, type AudienceRoomView } from "@/lib/room-feed";
import { votesLine } from "@/lib/room-discussion";
import { fetchRoomFeed, useRefreshMissingRoom, useRoomPoll } from "./use-room-poll";
import { openingChanged, openingDelay } from "./use-wall-session-refresh";
import { EmbedControls } from "./EmbedSession";
import type { EmbedVendor } from "@/lib/embed";
import { LiveRoomBrand } from "./LiveRoomBrand";
import { FeedPages } from "./FeedPages";
import { questionFeedHref, rankBefore, takesRank, type FeedOptions, type PhoneFeedView, type PublicFeedView } from "@/lib/feed";
import { banTimeLeft } from "@/lib/ban";
import { questionPinLabel, rankQuestions } from "@/lib/question-order";
import { AnsweredQuestion, QuestionAge, QuestionAgeClock } from "./QuestionAge";
import { actionsInFlight, attempt } from "@/lib/action-call";
import { MAX_DISPLAY_NAME, MAX_QUESTION } from "@/lib/limits";
import type { EarlierPage, Question, PublicRoom, RoomFollowMode } from "@/lib/rooms";
import { EarlierQuestions } from "./EarlierQuestions";
import { formatRoomStarts, sessionDisplayTime } from "@/lib/room-schedule";
import type { PublicSurvey } from "@/lib/surveys";
import { AudienceSurvey } from "./AudienceSurvey";
import { displayName, questionBody, surveyAnswer, wordCloudAnswer } from "@/lib/validation";
import { cleanVisibleText } from "@/lib/visible-text";
import { QuestionAnswer } from "./QuestionAnswer";
import { nameModerationBlockedMessage } from "@/lib/moderation-copy";
import { useDeviceZone } from "./useDeviceZone";

/** Screen 2 · the participant's room page. Phone-first; the desktop rendering
 *  is a widened phone.
 *
 *  Participation uses a signed cookie. Following uses a separate tab and a
 *  one-use ticket. Only that tab sees an account. Questions, votes
 *  and choices appear immediately, then settle to the server's result. */
export function RoomPage(props: {
  code: string;
  embed?: boolean;
  /** This is the configured demo room. Its open, non-embedded view gets the
   *  demo footer; the server decides its identity from `DEMO_ROOM_CODE`. */
  demo?: boolean;
  offer?: RoomOfferVariant;
  basePath?: string;
  room: PublicRoom;
  questions: Question[];
  view: PhoneFeedView;
  answeredCount: number;
  surveys: PublicSurvey[];
  options: FeedOptions;
  nextCursor: string | null;
  visitorName: string | null;
  hasVisitorCookie: boolean;
  /** A moderator of the owning workspace has excluded this visitor from its
   *  rooms. There is nothing here for them to read or do. */
  banned: boolean;
  banExpiresAt: string | null;
  /** Naming alone is blocked until this instant; asking and voting remain. */
  nameBlockedUntil?: string | null;
  /** How many of their own questions a moderator has not reached yet. */
  waitingOnModeration: number;
  initialFeed?: AudienceRoomView;
  opening?: { startsAt: string } | null;
  earlier?: EarlierPage;
  followMode?: RoomFollowMode;
  brandNonce?: string;
  meetingToolbar?: { vendor: EmbedVendor; origin: string };
}) {
  const { code, view, options, initialFeed, brandNonce, meetingToolbar, embed = false, basePath, demo = false } = props;
  const earlierView = view === "earlier";
  const feedView: PublicFeedView = view === "answered" ? "answered" : "audience";
  const [local, setLocal] = useState<{ initial: AudienceRoomView; snapshot: AudienceRoomView }>();
  const current = local?.initial === initialFeed ? local?.snapshot ?? initialFeed : initialFeed;
  const { room, questions, surveys, answeredCount, visitorName, hasVisitorCookie, banned, banExpiresAt,
    nameBlockedUntil, waitingOnModeration, nextCursor } = current ?? props;
  // Closed rooms remain readable and allow a returning follower to stop.
  const open = room.status === "open";
  const scheduledAt = props.opening?.startsAt;
  const deviceZone = useDeviceZone();
  const waiting = !open && props.opening;
  const waitingDate = waiting && deviceZone
    ? sessionDisplayTime(waiting.startsAt, deviceZone) : null;
  const logoKey = room.branded ? room.logoKey : null;
  const showPromotions = !room.branded && !demo;
  const base = basePath ?? `/r/${code}`;
  const router = useRouter();
  const refreshMissingRoom = useRefreshMissingRoom(code);
  const [asking, startAsking] = useTransition();
  const [asks, setAsks] = useState(0);
  const [voting, startVoting] = useTransition();
  const [namingPending, startNaming] = useTransition();
  const [answering, startAnswering] = useTransition();
  const [opening, startOpening] = useTransition();
  const reload = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recovery = useRef<{ code: string; ask: boolean } | null>(null);
  const selection = { ...options, view: feedView };
  const pollKey = questionFeedHref(base, options, view);
  const paused = asking || voting || namingPending || answering || opening;
  useEffect(() => () => {
    if (reload.current) clearTimeout(reload.current);
    reload.current = null;
  }, [initialFeed]);
  // The shared poll only reads. At the saved instant, refresh the ordinary
  // page so it can check the schedule and produce a cookie-aware open view.
  useEffect(() => {
    if (!scheduledAt || !initialFeed) return;
    const due = Date.now() + openingDelay(scheduledAt, initialFeed.readAt);
    let timer: ReturnType<typeof setTimeout>;
    function check() {
      const delay = due - Date.now();
      if (delay <= 0 && document.visibilityState === "visible" && !actionsInFlight()) {
        startOpening(() => router.refresh());
        return;
      }
      timer = setTimeout(check, delay > 0 ? Math.min(delay, 2_147_483_647) : 1000);
    }
    check();
    return () => clearTimeout(timer);
  }, [router, scheduledAt, initialFeed]);

  function applyReceipt(result: { state?: AudienceRoomView | null }) {
    const snapshot = result.state;
    if (!initialFeed || !snapshot) return;
    startTransition(() => setLocal(previous => {
      const last = previous?.initial === initialFeed ? previous.snapshot : initialFeed;
      return snapshot.readAt >= Math.max(last.readAt, last.waitingReadAt ?? 0) ? { initial: initialFeed, snapshot } : previous;
    }));
  }

  function submitWrite(write: () => Promise<ParticipantResult>, ask = false) {
    return attempt(async () => {
      try {
        const result = await write();
        applyReceipt(result);
        return result;
      } catch (error) {
        if (ask) setAsks(n => n + 1);
        recovery.current = { code, ask: ask || (recovery.current?.code === code && recovery.current.ask) };
        throw error;
      }
    });
  }

  function showRecent() {
    router.replace(questionFeedHref(base, { sort: "recent", cursor: null }, "audience"), { scroll: false });
  }

  useRoomPoll(pollKey, !!current, paused, async signal => {
      if (!current || !initialFeed || reload.current) return;
      if (recovery.current?.code === code) {
        const { ask } = recovery.current;
        recovery.current = null;
        // A newly saved question may be outside the current ranked page. Use
        // the normal Recent render for the one recovery read in that case.
        if (ask && (options.cursor || options.sort !== "recent" || view !== "audience")) {
          startOpening(showRecent);
          return;
        }
        const result = await readParticipantRoom(code, selection, embed, signal);
        if (!signal.aborted && !actionsInFlight()) applyReceipt(result);
        return;
      }
      const next = await fetchRoomFeed(code, signal, "audience", current.readAt);
      if (!next || signal.aborted || actionsInFlight()) return;
      refreshMissingRoom(next);
      if (next === "missing") return;
      if ((!open && next.feed.room.status === "open") || (room.sessionStartedAt !== next.feed.room.sessionStartedAt)
        || (!embed && !demo && openingChanged(scheduledAt, next.feed.room.nextAutoOpenAt))
        || (banned && banExpiresAt && Date.parse(banExpiresAt) <= Date.now())) {
        // A newly opened page needs its normal cookie-aware render. Spread
        // these one-time renders even when a whole room sees open together.
        reload.current = setTimeout(() => {
          reload.current = null;
          if (document.visibilityState === "visible" && !actionsInFlight()) startOpening(() => {
            if (!earlierView && options.cursor && room.sessionStartedAt !== next.feed.room.sessionStartedAt) {
              router.replace(questionFeedHref(base, { ...options, cursor: null }, view), { scroll: false });
            } else router.refresh();
          });
        }, Math.random() * 2000);
        return;
      }
      setLocal(previous => {
        const last = previous?.initial === initialFeed ? previous.snapshot : initialFeed;
        return { initial: initialFeed, snapshot: mergeRoomFeed(last, next, options, feedView) };
      });
  });
  useRoomPoll(pollKey, !!current && !earlierView && !!options.cursor && !banned, paused, async () => {
    if (!reload.current && recovery.current?.code !== code) startOpening(() => router.refresh());
  }, 30_000);
  // A vote can come back on a question outside the shared first page.
  const checkVotes = room.voteLimit != null && hasVisitorCookie;
  useRoomPoll(pollKey, !!current && !earlierView && open && !banned && (waitingOnModeration > 0 || checkVotes), paused, async signal => {
    if (!initialFeed || reload.current || recovery.current?.code === code) return;
    const state = await readParticipantWaiting(code, embed, signal);
    if (!state || signal.aborted || actionsInFlight()) return;
    setLocal(previous => {
      const last = previous?.initial === initialFeed ? previous.snapshot : initialFeed;
      return { initial: initialFeed, snapshot: mergeWaitingState(last, state, options.sort) };
    });
  }, 15_000);
  const roomChrome = <>
    {initialFeed && <LiveRoomBrand brand={room.brand} nonce={brandNonce} />}
    {meetingToolbar && <EmbedControls {...meetingToolbar} code={code} closed={room.status === "closed"} />}
  </>;
  const [optimisticSurveys, setOptimisticSurvey] = useOptimistic(surveys, updateSurveys);
  const answeringSurveys = useRef(new Set<string>());
  const [answeringIds, setAnsweringIds] = useState<ReadonlySet<string>>(() => new Set());
  const [surveyErrors, setSurveyErrors] = useState<Record<string, string>>({});
  const [optimisticQuestions, updateOptimistic] = useOptimistic(
    questions,
    updateQuestions,
  );
  const [used, setUsed] = useOptimistic(current?.openVoteCount ?? 0);
  const outOfVotes = room.voteLimit != null && used >= room.voteLimit;
  const tab = options.sort;
  const answeredView = view === "answered";
  const request = useRef<{ text: string; id: string } | null>(null);
  const ready = useRef<Promise<boolean> | null>(null);
  function prepare() {
    // The render already verified the cookie for this surface. The action
    // still checks it and admits the visitor to this room under the SQL lock.
    if (hasVisitorCookie) return Promise.resolve(true);
    return ready.current ??= (embed ? prepareEmbedParticipation() : prepareParticipation(code))
      .then(ok => { if (!ok) setCookiesOn(false); return ok; })
      .catch(() => { ready.current = null; setError("Could not connect. Reload to try again."); return false; });
  }
  const [naming, setNaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [nameBlock, setActiveNameBlock] = useState(nameBlockedUntil ?? null);
  const activeNameBlock = nameBlock && Date.parse(nameBlock) > (current?.readAt ?? 0) ? nameBlock : null;
  const [nameNotice, setNameNotice] = useState<string | null>(null);

  useEffect(() => {
    setActiveNameBlock(nameBlockedUntil ?? null);
    if (!nameBlockedUntil) setNameNotice(null);
  }, [nameBlockedUntil]);

  /* An anonymous participant *is* their cookie (`AGENTS.md § 1.1`): without one
     every action would mint a new participant, so one person would be able to
     vote as many times as they reloaded and could never be banned. So an open
     room asks for cookies before it offers anything to do.

     Starts `true` and is corrected after mount, because the server cannot know:
     the check is `navigator.cookieEnabled`, and a first paint that hid the room
     from everyone until JavaScript answered would be worse than a first paint
     that shows it. The real enforcement is the token itself — this is the
     explanation, not the gate. (`2026-09-03`, building `007`.) */
  const [cookiesOn, setCookiesOn] = useState(true);
  // Keep the initial assignment across refreshes, including an ineligible load.
  const [assignedOffer] = useState(props.offer);
  const offer = roomOfferEligible({ branded: room.branded, demo, embed }) ? assignedOffer : undefined;
  useEffect(() => {
    if (!offer) return;
    const analytics = window as Window & { clarity?: (method: "set", name: string, value: string) => void };
    analytics.clarity?.("set", "offer", offer);
  }, [offer]);
  useEffect(() => {
    setCookiesOn(navigator.cookieEnabled);
    if (hasVisitorCookie) ready.current = null;
    if (open && !banned && !hasVisitorCookie && navigator.cookieEnabled) void prepare();
  }, [open, banned, hasVisitorCookie]);

  const timer = open && !banned && view === "audience" ? current?.timer : undefined;
  const seconds = useTimerSeconds(timer, "minute");
  const ranked = useMemo(() => rankQuestions(optimisticQuestions, tab, false, timer?.questionId), [optimisticQuestions, tab, timer?.questionId]);

  function voteOnTime(keepGoing: boolean) {
    if (!timer || voting) return;
    startVoting(async () => {
      if (!await prepare()) return;
      const result = await submitWrite(() => setTimerVote(code, timer.questionId, timer.roundId, keepGoing, selection, embed, offer));
      setError("error" in result ? result.error : null);
    });
  }

  const follow = useRoomFollow(code, cookiesOn ? props.followMode : undefined, open, asks);
  const firstMine = ranked.find(q => q.mine && !q.id.startsWith("optimistic:"));

  function vote(q: Question) {
    // While a vote saves, a press is ignored rather than the button disabled:
    // disabling the focused button drops keyboard focus to the page, and a
    // second Space to take the vote back did nothing (L35, BACKLOG 35).
    if (voting || q.id.startsWith("optimistic:") || (outOfVotes && !q.voted)) return;

    startVoting(async () => {
      updateOptimistic({ type: "vote", id: q.id, voted: !q.voted });
      if (room.voteLimit != null) setUsed(used + (q.voted ? -1 : 1));
      if (!await prepare()) return;
      const result = await submitWrite(() => setVote(code, q.id, !q.voted, selection, embed, offer));
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setError(null);
    });
  }

  /** Resolves true once the question is saved, false when it was not — the ask
   *  box then puts the text back unless the person has started another. */
  function ask(text: string): Promise<boolean> {
    if (!request.current || request.current.text !== text) request.current = { text, id: crypto.randomUUID() };
    const requestId = request.current.id;
    const optimisticId = `optimistic:${crypto.randomUUID()}`;

    return new Promise<boolean>(resolve => startAsking(async () => {
      if (!answeredView) updateOptimistic({
        type: "add-question",
        question: {
          id: optimisticId,
          text,
          votes: room.voteLimit == null ? 1 : 0,
          // This is only a provisional state on the asker's phone. SQL reads
          // the current setting under its room lock; the action receipt adopts
          // that result if the host changed moderation while this ask was sent.
          status: room.moderated ? "pending" : "approved",
          pinned: false,
          byName: visitorName,
          mine: true,
          voted: room.voteLimit == null,
          createdAt: new Date().toISOString(),
          participantId: null,
          answer: null,
          answeredAt: null,
        },
      });

      if (!await prepare()) {
        resolve(false);
        return;
      }
      const result = await submitWrite(() => askQuestion(code, text, requestId, selection, embed, offer), true);
      if ("error" in result) {
        setError(result.error);
        resolve(false);
        return;
      }
      setAsks(n => n + 1);
      request.current = null;
      setError(null);
      resolve(true);
      // A saved question can be outside the first ranked page. Recent makes
      // the confirmed row visible even in a busy, unmoderated room.
      if (answeredView || options.cursor || tab !== "recent") {
        showRecent();
      }
    }));
  }

  function saveName() {
    const parsed = displayName.safeParse(nameDraft);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.code === "custom"
        ? "Enter a visible display name or leave the field blank."
        : `A display name is at most ${MAX_DISPLAY_NAME} characters.`);
      return;
    }
    const next = parsed.data ?? "";
    startNaming(async () => {
      if (!await prepare()) return;
      const result = await submitWrite(() => setDisplayName(code, next, selection, embed, offer));
      if ("error" in result) {
        if ("nameBlockedUntil" in result && result.nameBlockedUntil) {
          setActiveNameBlock(result.nameBlockedUntil);
          setNameNotice(result.error);
          setNaming(false);
          setError(null);
          return;
        }
        setError(result.error);
        return;
      }
      setError(null);
      setNaming(false);

    });
  }

  function setSurveyPending(id: string, pending: boolean) {
    if (pending) answeringSurveys.current.add(id);
    else answeringSurveys.current.delete(id);
    setAnsweringIds(new Set(answeringSurveys.current));
  }

  function setSurveyError(id: string, message: string | null) {
    setSurveyErrors(current => {
      const next = { ...current };
      if (message) next[id] = message;
      else delete next[id];
      return next;
    });
  }

  function answer(survey: PublicSurvey, optionIds: string[]) {
    if (survey.kind === "word_cloud" || answeringSurveys.current.has(survey.id)) return;
    const parsed = surveyAnswer.safeParse({ surveyId: survey.id, optionIds });
    if (!parsed.success) {
      setSurveyError(survey.id, "Choose an answer before continuing.");
      return;
    }
    const current = survey;
    setSurveyError(current.id, null);
    setSurveyPending(current.id, true);
    startAnswering(async () => {
      // Only this card's choice is optimistic. Each survey keeps its own receipt.
      setOptimisticSurvey({ id: current.id, survey: { ...current, mine: optionIds } });
      try {
        if (!await prepare()) return;
        const result = await submitWrite(() => answerSurvey(code, current.id, optionIds, selection, embed, offer));
        if ("error" in result) setSurveyError(current.id, result.error);
        else if ("state" in result) {
          const saved = result.state?.surveys.find(item => item.id === current.id);
          if (saved) setOptimisticSurvey({ id: current.id, survey: saved });
        }
      } finally {
        setSurveyPending(current.id, false);
      }
    });
  }

  function answerText(survey: PublicSurvey, text: string) {
    if (survey.kind !== "word_cloud" || answeringSurveys.current.has(survey.id)) return;
    const parsed = wordCloudAnswer.safeParse({ surveyId: survey.id, text });
    if (!parsed.success) { setSurveyError(survey.id, "Use 1–40 characters for your response."); return; }
    const current = survey;
    setSurveyError(current.id, null);
    setSurveyPending(current.id, true);
    startAnswering(async () => {
      try {
        if (!await prepare()) return;
        const result = await submitWrite(() => answerWordCloud(code, current.id, parsed.data.text, selection, embed, offer));
        if ("error" in result) setSurveyError(current.id, result.error);
      } finally {
        setSurveyPending(current.id, false);
      }
    });
  }

  let rank = rankBefore(options.cursor);
  const waitingCard = waiting && <FeedInset><Panel><PanelPane><Stack gap="var(--s-2)">
    <Label>Next session</Label>
    <PanelTitle>{waitingDate ? <time dateTime={waiting.startsAt}>{waitingDate}</time> : "The room opens at the scheduled time"}</PanelTitle>
    <PanelNote>The room opens by itself then, at this same link.
      {room.status === "closed" && " Until then you can read the last session’s questions."}</PanelNote>
  </Stack></PanelPane></Panel></FeedInset>;
  const waitingField = waiting && <Field
    input={<FieldInput value="" readOnly disabled aria-label="Ask a question"
      placeholder={waitingDate ? `Asking opens ${waitingDate}` : "Asking opens at the scheduled time"} />}
    send={<FieldSend disabled>{QUESTION_CONTROLS.ask}</FieldSend>}
    meta={room.status === "closed" && <span>Between sessions · the last session’s questions stay here to read</span>}
  />;

  if (room.status === "prepared") {
    const starts = formatRoomStarts(room.startsAt, room.startsTz);
    return (
      <>{roomChrome}<Screen participant compact={embed} meeting={embed} branded={room.branded} demo={demo} offer={offer}>
        <RoomHead name={room.name} live={false} stats={[]} logoKey={logoKey} />
        {waiting ? <>{waitingCard}{waitingField}</> : <Empty center middle>
          <EmptyTitle small>This room hasn&apos;t opened yet</EmptyTitle>
          {starts && <EmptyBody small>{starts}</EmptyBody>}
        </Empty>}
      </Screen></>
    );
  }

  // A ban and a browser with cookies switched off end the same way — there is
  // nothing on this page for them — but for opposite reasons, so they say
  // different things.
  if (banned) {
    return (
      <>{roomChrome}<Screen participant compact={embed} meeting={embed} branded={room.branded} demo={demo} offer={offer}>
        <RoomHead name={room.name} live={false} stats={[]} logoKey={logoKey} />
        <Empty center middle>
          <EmptyTitle small>You can&rsquo;t take part in this room right now.</EmptyTitle>
          {follow}
          <EmptyBody small>
            A moderator paused your participation across this organization&rsquo;s rooms. You can take
            part here again {banExpiresAt ? banTimeLeft(banExpiresAt) : "after the 24-hour ban ends"}.
          </EmptyBody>
          <EmptyFine>Your existing questions stay hidden. If this looks wrong, speak to whoever is running the session.</EmptyFine>
        </Empty>
      </Screen></>
    );
  }

  if (open && !cookiesOn) {
    return (
      <>{roomChrome}<Screen participant compact={embed} meeting={embed} branded={room.branded} demo={demo} offer={offer}>
        <RoomHead name={room.name} live stats={[]} logoKey={logoKey} />
        <Empty center middle>
          <Icon glyph={CookieIcon} size={22} />
          <EmptyTitle small>Turn cookies on to join this room.</EmptyTitle>
          <EmptyBody small>
            An open room has to be able to tell you apart from everyone else in it — that is what
            keeps your question yours and counts your vote and survey answer once. We do it with one cookie that
            holds a random number and nothing else: no account, no name, no tracking.
          </EmptyBody>
          <EmptyFine>
            Allow cookies for this site and reload. Reading a closed room needs none.
          </EmptyFine>
        </Empty>
      </Screen></>
    );
  }

  // Read each receipt from the server snapshot so an optimistic choice or a
  // refused save cannot show this participant the invitation. One invitation
  // per page, on the first answered card in display order: the cards sit above
  // the question field, so a line per answered survey would push Ask down once
  // per live survey (Phase 014 review round 1, `2026-12-07`).
  const offeredSurveyId = surveys
    .find(survey => survey.kind === "word_cloud" ? survey.answered : survey.mine.length > 0)?.id ?? null;
  return (
    <>{roomChrome}<Screen participant compact={embed} meeting={embed} branded={room.branded} demo={demo} demoDisclosure={demo && open && !embed} offer={offer}>
      {/* The demo demonstrates an ordinary room, so nothing special precedes
          its name. Its footer alone carries the pitch and reset disclosure.
          Closed demos do not reset: they need only the ordinary, unconditional
          offer. Prepared, banned and cookie-required branches likewise render
          the ordinary footer; embeds keep the ordinary meeting surface. */}
      <RoomHead
        logoKey={logoKey}
        name={room.name}
        live={open}
        stats={[
          { label: "Active (5m)", value: room.here },
          { label: "Questions", value: room.questionCount },
          open
            ? { label: "Open", value: room.openFor ?? "—" }
            : { label: "Closed", value: room.closedOn ?? "—" },
        ]}
      >
      </RoomHead>
      {waitingCard}

      {!earlierView && optimisticSurveys.map(survey => <AudienceSurvey key={survey.id} survey={survey} pending={answeringIds.has(survey.id)}
        roomOpen={open} answer={(optionIds) => answer(survey, optionIds)} answerText={(text) => answerText(survey, text)}
        error={surveyErrors[survey.id] ?? null}
        promotion={showPromotions && survey.id === offeredSurveyId ? <SurveyOffer meeting={embed} variant={offer} /> : undefined} />)}
      {!earlierView && Object.entries(surveyErrors).filter(([id]) => !optimisticSurveys.some(survey => survey.id === id)).map(([id, message]) => <PanelPane key={id}>
        <span role="alert"><FieldError>{message}</FieldError></span>
      </PanelPane>)}

      <RoomViews>
        <TabsNavigation label="Question view">
          <TabLink selected={view === "audience"}
            href={questionFeedHref(base, { ...options, cursor: view === "audience" ? options.cursor : null }, "audience")}>
            {/* A closed room is not live (owner, `2026-11-07`, call 2). */}
            {open ? "Live" : "Questions"}
          </TabLink>
          <TabLink selected={answeredView}
            href={questionFeedHref(base, { ...options, cursor: answeredView ? options.cursor : null }, "answered")}>
            Answered ({answeredCount})
          </TabLink>
          {!!props.earlier?.questionCount && <TabLink selected={earlierView} prefetch={false}
            href={questionFeedHref(base, { ...options, cursor: earlierView ? options.cursor : null }, "earlier")}>
            Earlier ({props.earlier.questionCount})
          </TabLink>}
        </TabsNavigation>
      </RoomViews>

      {!earlierView && ranked.length > 0 && (
        <nav className="tabs" aria-label="Question order">
          <TabLink selected={tab === "top"} replace prefetch={false}
            href={questionFeedHref(base, { sort: "top", cursor: null }, view)}>
            Top
          </TabLink>
          <TabLink selected={tab === "recent"} replace prefetch={false}
            href={questionFeedHref(base, { sort: "recent", cursor: null }, view)}>
            Recent
          </TabLink>
        </nav>
      )}

      {earlierView ? <Feed><EarlierQuestions page={props.earlier} zone={deviceZone} /></Feed>
        : <QuestionAgeClock><Feed>
        {open && !answeredView && room.voteLimit != null && <FeedInset>
          <PanelNote><span role="status">{votesLine(room.voteLimit, used)}</span></PanelNote>
        </FeedInset>}
        {!firstMine && follow}
        {ranked.length === 0 ? (
          <Empty center>
                {/* The same title in both states, because this screen cannot tell the
                difference it used to claim. A moderated room whose questions were
                never approved shows nothing to anyone but their own askers, so
                "No questions were asked." was false for exactly the rooms most
                likely to be empty — and stage D made it contradict itself, since
                the host can now turn moderation off on a closed room and publish
                the very questions this line said did not exist. The queue is
                what this page can see, so the queue is what it talks about
                (round 12, `2026-09-17`, inside round 11's own fix).

                The body no longer says the queue "stays as it ended" either
                (round 13, same day, inside round 12's own fix). `RoomModeration`
                is mounted on a closed console too and `set_room_moderation`
                does not look at room status, so a host can close a moderated
                room and afterwards publish every question that was waiting —
                the list a stranger had just been told was finished. Closing
                stops asking and voting, which is all this sentence now claims,
                because it is the part that is true of every closed room.

                And the body no longer says "the first" either. Round 12 took
                the history out of the title and left it standing one line
                below, dressed as an invitation: this feed withholds other
                people's pending questions, so a room holding three of them
                renders this very block and told the reader theirs would be
                first. An imperative makes a claim about the room just as a
                sentence does, and this one is false wherever the title's was.
                (`2026-09-17`, reading the code after the sweep.) */}
            <EmptyTitle small>{answeredView ? "No answered questions yet." : "The queue is empty."}</EmptyTitle>
            {(answeredView || !waiting) && <EmptyBody small>
              {answeredView
                ? "Questions the host has marked answered appear here."
                : open
                ? "Ask a question. The room votes, the list re-ranks, and the top one is what the host takes next."
                : "This room is closed. Asking and voting are off."}
            </EmptyBody>}
          </Empty>
        ) : (
          ranked.map((q) => {
            const waiting = q.status === "pending";
            const answered = q.status === "answered";
            const timed = q.status === "approved" && timer?.questionId === q.id;
            const pinLabel = !timed && questionPinLabel(q, current?.upNextId ?? null, open);
            const rejected = q.status === "hidden" && q.moderationSource === "ai" && q.mine;
            if (takesRank(q.status)) rank += 1;

            return (
              <Fragment key={q.id}><QRow
                variant={
                  q.pinned ? "pinned" : answered ? "answered" : waiting || rejected ? "pending" : undefined
                }
                gutter={rejected ? <Icon glyph={X} size={13} /> : waiting ? <Icon glyph={Hourglass} size={13} /> : answered ? <Icon glyph={Check} size={13} /> : pad(rank)}
                text={q.text}
                actions={timed && !seconds && <TimerBallot timer={timer} vote={current?.timerVote} busy={voting} onVote={voteOnTime} />}
                answer={q.answer ? <QuestionAnswer body={q.answer} answered={answered} /> : undefined}
                meta={
                  <>
                    {timed && <PhoneTimer seconds={seconds} />}
                    {pinLabel && (
                      <Chip>
                        <Icon glyph={Pin} size={10} /> {pinLabel}
                      </Chip>
                    )}
                    {answered && <AnsweredQuestion at={q.answeredAt} />}
                    {waiting && (
                      <>
                        <Chip>Waiting for the host</Chip>
                        <By>only you can see it</By>
                      </>
                    )}
                    {rejected && (
                      <>
                        <Chip>Not accepted in this room.</Chip>
                        <By>only you can see it</By>
                      </>
                    )}
                    {q.byName && <By>{q.byName}</By>}
                    {q.mine && <By>you asked this</By>}
                    {/* Beside "4 min left", an asked age reads as a second clock. */}
                    {!answered && !timed && <QuestionAge at={q.createdAt} />}
                  </>
                }
                vote={
                  <Vote
                    count={q.votes}
                    on={q.voted}
                    disabled={!open || answered || rejected || q.id.startsWith("optimistic:") || (outOfVotes && !q.voted)}
                    aria-disabled={voting || undefined}
                    onClick={() => vote(q)}
                  />
                }
              />
              {firstMine === q && follow}</Fragment>
            );
          })
        )}
      </Feed></QuestionAgeClock>}
      <FeedPages base={base} cursor={options.cursor} nextCursor={earlierView ? props.earlier?.nextCursor ?? null : nextCursor} sort={tab} view={view} />

      {!earlierView && (!open ? waitingField || (
        <Field
          input={
            <FieldInput
              value=""
              readOnly
              disabled
              placeholder="This room is closed"
              aria-label="Ask a question"
              onChange={() => undefined}
            />
          }
          send={
            <FieldSend disabled>{QUESTION_CONTROLS.ask}</FieldSend>
          }
          meta={
            <>
              <span>The host stopped taking questions · {answeredView ? "answered questions stay" : "the live queue stays"} here to read</span>
              <FieldCount>—</FieldCount>
            </>
          }
        />
      ) : (
        /* The ask box owns its draft, so a keystroke re-renders the box and not
           the room. The draft used to live here, and every letter re-rendered
           the question list, the survey cards and every vote button under it
           (`2026-09-25`). It stays mounted while the name field is open, so a
           half-typed question survives a detour to set a name. */
        <AskBox
          asking={asking}
          onAsk={ask}
          swap={naming && !activeNameBlock ? (
            <Field
              input={
                <FieldLine
                  value={nameDraft}
                  autoFocus
                  placeholder="Your display name"
                  aria-label="Your display name"
                  onChange={(e) => setNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) saveName();
                    if (e.key === "Escape") {
                      setError(null);
                      setNaming(false);
                    }
                  }}
                />
              }
              send={
                <FieldSend onClick={saveName} disabled={namingPending}>
                  Save
                </FieldSend>
              }
              meta={
                <>
                  {error ? (
                    <FieldError>{error}</FieldError>
                  ) : (
                    <span>Shown on your questions · leave empty to stay a guest</span>
                  )}
                  <TextCount text={nameDraft} max={MAX_DISPLAY_NAME} />
                </>
              }
            />
          ) : null}
          status={error ? (
            <FieldError>{error}</FieldError>
          ) : activeNameBlock ? (
            <span>
              Naming · <FieldYou disabled>Unavailable</FieldYou> ·{" "}
              {nameNotice ?? nameModerationBlockedMessage(activeNameBlock)}
            </span>
          ) : (
            <span>
              {(room.moderated || waitingOnModeration > 0) && (
                <>
                  <Icon glyph={ShieldCheck} size={11} />{" "}
                  {waitingOnModeration > 0
                    ? `${waitingOnModeration} waiting for review · `
                    : "Reviewed before it appears · "}
                </>
              )}
              Asking as{" "}
              <FieldYou
                onClick={() => {
                  setNameDraft(visitorName ?? "");
                  setNaming(true);
                }}
              >
                {visitorName ?? "Guest · add a name"}
              </FieldYou>
            </span>
          )}
        />
      ))}
    </Screen></>
  );
}

/** The ask field and its own draft. `swap` replaces the field (with the name
 *  field) without unmounting it, which is what keeps the draft. */
function AskBox({ asking, onAsk, swap, status }: {
  asking: boolean;
  onAsk: (text: string) => Promise<boolean>;
  swap: ReactNode;
  status: ReactNode;
}) {
  const [draft, setDraft] = useState("");
  if (swap !== null) return swap;

  function submit() {
    const parsed = questionBody.safeParse(draft);
    if (!parsed.success || asking) return;
    setDraft("");
    // Put the text back if it did not go through, unless a new one is started.
    void onAsk(parsed.data).then(sent => { if (!sent) setDraft(current => current || draft); });
  }

  return (
    <Field
      input={
        <FieldInput
          value={draft}
          placeholder="Ask a question"
          aria-label="Ask a question"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
      }
      send={
        <FieldSend onClick={submit} disabled={asking || cleanVisibleText(draft).trim().length > MAX_QUESTION}>
          {QUESTION_CONTROLS.ask}
        </FieldSend>
      }
      meta={
        <>
          {status}
          <TextCount text={draft} max={MAX_QUESTION} />
        </>
      }
    />
  );
}

function TextCount({ text, max }: { text: string; max: number }) {
  const length = cleanVisibleText(text).trim().length;
  return <FieldCount full={length >= max}>{length}/{max}</FieldCount>;
}

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));

type OptimisticUpdate =
  | { type: "add-question"; question: Question }
  | { type: "vote"; id: string; voted: boolean };

function updateQuestions(state: Question[], update: OptimisticUpdate): Question[] {
  if (update.type === "add-question") return [...state, update.question];

  return state.map((question) => {
    if (question.id !== update.id) return question;
    const { voted } = update;
    if (question.voted === voted) return question;
    return {
      ...question,
      voted,
      votes: Math.max(0, question.votes + (voted ? 1 : -1)),
    };
  });
}

function updateSurveys(state: PublicSurvey[], update: { id: string; survey: PublicSurvey }): PublicSurvey[] {
  return state.map(survey => survey.id === update.id ? update.survey : survey);
}
