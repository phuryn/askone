"use client";

import { Fragment, useEffect, useId, useLayoutEffect, useOptimistic, useRef, useState, useTransition, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, Check, Hourglass, MessageSquarePlus, MessageSquareText, Pin, ShieldCheck, Trash, Undo2, UserX, X } from "lucide-react";
import { type ConsoleTimer, type TimerCommand } from "@/lib/question-timer";
import { TimerDecision, TimerMarker, TimerStart, TimerStarts, TimerTools, useTimerSeconds } from "./QuestionTimer";
import { QUESTION_CONTROLS } from "@/lib/question-controls";
import {
  Btn,
  By,
  Chip,
  Cluster,
  Empty,
  EmptyTitle,
  FieldError,
  Icon,
  MonoAction,
  More,
  Overlay,
  PanelDisclosure,
  PanelNote,
  PanelPane,
  PanelTitle,
  QRow,
  QuestionGroup,
  Stack,
  VoteCount,
  type OverlayHandle,
} from "@/components/kit";
import {
  markAnswered, markUnanswered, setPinned,
  changeQuestionTimer,
  banParticipant,
  deleteAiRejectedQuestions,
  deleteQuestion,
  moderateConsoleQuestion,
  readHeldConsoleQuestions,
  undoConsoleModeration,
  unapproveQuestion,
  type ActionResult,
} from "@/app/actions";
import { attempt } from "@/lib/action-call";
import type { ConsoleQuestion, Question } from "@/lib/rooms";
import { takesRank, type FeedOptions, type MemberFeedView } from "@/lib/feed";
import { questionPinLabel, rankQuestions } from "@/lib/question-order";
import { AnsweredQuestion, QuestionAge, QuestionAgeClock, WaitingForYou } from "./QuestionAge";
import { banTimeLeft } from "@/lib/ban";
import { newQuestionsLabel, splitArrivals } from "@/lib/question-arrivals";
import { inHeldOrder, queueOrder, reconcileDecision, snapshotIncludes, type ConsoleDecision, type HeldQuestionState, type HeldRow, type QueueOrder, type RowDecision } from "@/lib/console-moderation";
import { PRESENTER_UNDO_MS } from "@/lib/presenter-controls";
import { EmailWaitingGroup, EmailWaitingMark } from "./AnswerEmailControls";
import { QuestionAnswer } from "./QuestionAnswer";
import { useQuestionListActivity } from "./useQuestionListActivity";

type ConsoleOrder = QueueOrder & { rejected: HeldRow[]; approving: boolean };

/** The moderator's queue.
 *
 *  `prompts/007`: a question asked into an organization's room is `pending`
 *  until someone here approves it, and an approved one can be sent back. Every
 *  decision is a Server Action that re-checks its permission against the
 *  workspace that owns the room. What this component does is decide what to
 *  *show*, never what is allowed, and it shows each control under the
 *  permission its action checks: moderation verbs under `question:moderate`, the ban
 *  under `participant:ban` (`docs/permissions.md`).
 *
 *  Top starts with the oldest waiting questions. Recent retains the public
 *  room's newest-first order. Audience mode removes every moderation control. */
export function ModeratedQuestions({
  code,
  questions,
  answersByEmail,
  emailConfigured,
  aiRejectedQuestions = [],
  aiRejectedCount = 0,
  roomRejectedCount = aiRejectedCount,
  snapshot = null,
  upNextId = null,
  timing,
  canModerate,
  canBan,
  closed = false,
  sort = "top",
  view = "moderate",
  atEnd = false,
  rankFrom = 0,
}: {
  code: string;
  questions: ConsoleQuestion[];
  answersByEmail?: boolean;
  emailConfigured?: boolean;
  aiRejectedQuestions?: Question[];
  aiRejectedCount?: number;
  roomRejectedCount?: number;
  snapshot?: string | null;
  upNextId?: string | null;
  timing?: ConsoleTimer & { minutes: number; sessionId: string; organization: string };
  canModerate: boolean;
  canBan: boolean;
  closed?: boolean;
  sort?: FeedOptions["sort"];
  view?: MemberFeedView;
  atEnd?: boolean;
  /** The number before this page's first row (`rankBefore`), so page 2 goes on from 51. */
  rankFrom?: number;
}) {
  const [pending, startMoving] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [bannedUntil, setBannedUntil] = useState<string | null>(null);
  const [editingComment, setEditingComment] = useState<{ id: string; startedAnswered: boolean } | null>(null);
  const [deletion, setDeletion] = useState<Question | "ai-rejected" | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteStatus, setDeleteStatus] = useState<string | null>(null);
  const deleteDialog = useRef<OverlayHandle>(null);
  const deleteReceipt = useRef<HTMLDivElement>(null);
  const deleteDescription = useId();
  const commentTriggers = useRef(new Map<string, HTMLButtonElement>());
  const [optimistic, moveOptimistic] = useOptimistic(questions, applyMove);
  const [decisions, setDecisions] = useState<Record<string, RowDecision>>({});
  const [hold, setHold] = useState<ConsoleOrder | null>(null);
  const displayedOrder = useRef<ConsoleOrder | null>(null);
  const [now, setNow] = useState(0);
  const [heldStates, setHeldStates] = useState<{ key: string; rows: Map<string, HeldQuestionState> } | null>(null);
  const router = useRouter();
  const rows = useRef(new Map<string, HTMLElement>());
  const list = useRef<HTMLDivElement>(null);
  const { listActive, preserveFocusOnReorder } = useQuestionListActivity(list);
  const editorOffset = useRef<number | null>(null);
  const writing = useRef(new Set<string>());
  const lastClick = useRef<{ id: string; x: number; y: number; scroll: number; time: number } | null>(null);
  const queuedUndo = useRef(new Set<string>());
  const audience = view === "audience";
  const answeredView = view === "answered";
  const timer = timing?.timer;
  const expired = useTimerSeconds(timer, "expiry") === 0;
  const canTime = canModerate && !closed && !audience && !answeredView && timing;
  const canStart = canTime && !timer;
  const latest = new Map([...optimistic, ...aiRejectedQuestions].map(q => [q.id, q]));
  const reconciled = new Map(latest);
  for (const [id, decision] of Object.entries(decisions)) {
    const row = reconcileDecision(decision, latest.get(id), snapshot);
    if (row) reconciled.set(id, row);
    else reconciled.delete(id);
  }
  const visible = [...reconciled.values()].filter(q => q.status !== "hidden" && (answeredView
    ? q.status === "answered"
    : audience ? q.status === "approved" : q.status !== "answered"));
  const rejected = [...reconciled.values()].filter(q => q.status === "hidden" && q.moderationSource === "ai");

  // Arrivals wait behind a count instead of pushing the queue down under the
  // moderator's pointer (`src/lib/question-arrivals.ts`). HostRoom keys this
  // component by view, sort and page, so each of those starts with all known.
  const [known, setKnown] = useState<ReadonlySet<string>>(() => new Set(questions.map(q => q.id)));
  // Now can enter from a different page. Show it as soon as the hold lifts.
  const knownWithNow = timer && !hold ? new Set(known).add(timer.questionId) : known;
  const { shown, held } = splitArrivals(visible, knownWithNow, hold !== null);
  const showEmail = answersByEmail && canModerate && !audience;
  // Only current page data can assert a follow. A cached receipt or a held
  // row that has dropped off this page must never bring the mark back.
  const marked = new Set(showEmail ? questions.filter(q => q.emailWaiting).map(q => q.id) : []);
  const waitingIds = new Set(shown.filter(q => marked.has(q.id) && !q.answer?.trim()).map(q => q.id));
  const order = queueOrder(rankQuestions(shown, sort, !audience && !answeredView, timer?.questionId), waitingIds, closed, hold);
  const mainRows = order.main;
  const divider = closed && showEmail ? order.waiting.size : 0;
  // The note sits above the held rows, so it holds with them; dropping it
  // mid-Undo moved every row below (round 44, 2026-12-18).
  const approving = hold ? hold.approving : shown.some(item => waitingIds.has(item.id) && item.status === "pending");
  const rejectedRows = inHeldOrder(hold?.rejected ?? null, rankQuestions(rejected, "recent"));
  const missingIds = hold && canModerate ? [...hold.main, ...hold.rejected].map(row => row.question.id)
    .filter(id => (!latest.has(id) || decisions[id]?.error) && !writing.current.has(id)).sort().join(",") : "";
  const stateKey = `${snapshot}|${missingIds}`;
  useEffect(() => {
    if (!missingIds) return;
    let active = true;
    // A row falling off a ranked page looks just like a delete in the page
    // response. Read it by ID before saying what happened or disabling a save.
    void attempt(() => readHeldConsoleQuestions(code, missingIds.split(","))).then(result => {
      if (active && !("error" in result)) setHeldStates({ key: stateKey, rows: new Map(result.map(row => [row.id, row])) });
    });
    return () => { active = false; };
  }, [code, missingIds, stateKey]);
  const observed = heldStates?.key === stateKey ? heldStates.rows : undefined;

  useLayoutEffect(() => {
    if (!editingComment) {
      editorOffset.current = null;
      return;
    }
    const editor = rows.current.get(editingComment.id)?.querySelector("textarea");
    if (!editor) return;
    const offset = editor.getBoundingClientRect().top + window.scrollY;
    // Preserve the editor's viewport position if an updating row above it
    // changes height. Absolute placement also lets the moderator scroll.
    if (editorOffset.current !== null && offset !== editorOffset.current) {
      window.scrollBy({ top: offset - editorOffset.current, behavior: "instant" });
    }
    editorOffset.current = offset;
  });
  const shownUnknown = shown.filter(q => !known.has(q.id)).map(q => q.id).join(",");
  useEffect(() => {
    // An empty queue shows its first arrivals at once. Remember them, or the
    // next arrival would be inserted above them instead of held.
    if (shownUnknown) setKnown(prev => new Set([...prev, ...shownUnknown.split(",")]));
  }, [shownUnknown]);
  const listStart = useRef<HTMLDivElement>(null);
  const deadlines = Object.values(decisions).map(row => row.until).filter((until): until is number => until !== undefined && until > now);
  const nextDeadline = Math.min(...deadlines);
  const busyDeciding = Object.values(decisions).some(row => row.phase === "writing" || row.phase === "undoing");
  useEffect(() => {
    if (!Number.isFinite(nextDeadline)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, nextDeadline - Date.now()));
    return () => clearTimeout(timer);
  }, [nextDeadline]);
  const decisionHeld = busyDeciding || Boolean(editingComment) || Number.isFinite(nextDeadline);
  useLayoutEffect(() => {
    if (canModerate && (listActive || decisionHeld || pending || deletion)) holdOrder();
    else if (hold) {
      preserveFocusOnReorder();
      setHold(null);
    }
    displayedOrder.current = measureOrder();
  });
  useEffect(() => {
    const finished = Object.entries(decisions).filter(([, row]) => row.until !== undefined && row.until <= now
      && (row.error || snapshotIncludes(snapshot, row.transaction)));
    if (finished.length === 0) return;
    setDecisions(current => {
      const next = { ...current };
      for (const [id, row] of finished) if (next[id] === row) delete next[id];
      return next;
    });
  }, [decisions, now, snapshot]);
  useEffect(() => {
    // The trigger can disappear with its question or the entire recovery list.
    // Bring the result into view even when that list followed a long queue.
    if (deleteStatus) deleteReceipt.current?.focus();
  }, [deleteStatus]);

  function reveal() {
    if (decisionHeld || pending || deletion) return;
    displayedOrder.current = null;
    setHold(null);
    setKnown(new Set(visible.map(q => q.id)));
    requestAnimationFrame(() => {
      const start = listStart.current;
      if (!start) return;
      // The button sits at the bottom of the screen; the arrivals lead the list.
      if (start.getBoundingClientRect().top < 0) start.scrollIntoView({ block: "start" });
      start.focus({ preventScroll: true });
    });
  }
  /* Always mounted, empty when nothing waits, so a screen reader hears the
     count arrive; it floats, so appearing moves nothing on the page. */
  const arrivals = <div className="feed-new" role="status">
    {held.length > 0 && <Btn variant="primary" size="sm" tap type="button" disabled={decisionHeld || pending || Boolean(deletion)} onClick={reveal}>
      {newQuestionsLabel(held.length)} <Icon glyph={ArrowUp} size={14} />
    </Btn>}
  </div>;

  function holdOrder() {
    if (!hold) setHold(displayedOrder.current ?? measureOrder());
  }

  function measureOrder(): ConsoleOrder {
    const measure = ({ question }: HeldRow) => ({ question, minHeight: rows.current.get(question.id)?.getBoundingClientRect().height });
    return { main: mainRows.map(measure), waiting: order.waiting, rejected: rejectedRows.map(measure), approving };
  }

  function rowRef(id: string) {
    return (node: HTMLElement | null) => {
      if (node) rows.current.set(id, node);
      else rows.current.delete(id);
    };
  }

  function runTimer(questionId: string, command: TimerCommand) {
    if (!canTime) throw new Error("Missing timer controls");
    const { organization, sessionId } = canTime;
    return changeQuestionTimer(code, { organization, sessionId, questionId, command });
  }

  function changeTime(id: string, command: TimerCommand) {
    if (pending) return;
    holdOrder();
    startMoving(async () => {
      const result = await attempt(() => runTimer(id, command));
      setError("error" in result ? result.error : null);
      if ("error" in result) router.refresh();
    });
  }

  function decide(event: MouseEvent, question: Question, decision: ConsoleDecision | "answer") {
    const { id } = question;
    const last = lastClick.current;
    if (writing.current.has(id) || event.detail > 1 || (event.detail > 0 && last && last.id !== id && last.scroll === window.scrollY
      && event.timeStamp - last.time < 500 && Math.hypot(event.clientX - last.x, event.clientY - last.y) < 4)) return;
    lastClick.current = { id, x: event.clientX, y: event.clientY, scroll: window.scrollY, time: event.timeStamp };
    holdOrder();
    writing.current.add(id);
    const row: RowDecision = { before: question, decision, phase: "writing" };
    setDecisions(current => ({ ...current, [id]: row }));
    if (decision === "recover") setKnown(current => new Set(current).add(id));
    void attempt(async () => {
      if (decision !== "answer") return moderateConsoleQuestion(code, id, decision);
      if (!timer) return { error: "The timer changed." };
      const result = await runTimer(id, { action: expired ? "moveOn" : "markAnswered", roundId: timer.roundId });
      if ("error" in result || "receipt" in result) return result;
      return { error: "Couldn’t confirm the answer." };
    }).then(result => {
      writing.current.delete(id);
      const requestedUndo = queuedUndo.current.delete(id);
      const until = Date.now() + PRESENTER_UNDO_MS;
      if ("error" in result) {
        setDecisions(current => ({ ...current, [id]: { ...row, phase: "failed", error: result.error, until } }));
        router.refresh();
      } else {
        const committed: RowDecision = { ...row, phase: "committed", receipt: result.receipt, transaction: result.receipt.transaction, until };
        if (requestedUndo) undo(committed);
        else setDecisions(current => ({ ...current, [id]: committed }));
      }
    });
  }

  function undo(row: RowDecision) {
    const { before: { id }, receipt } = row;
    if (row.phase === "writing") {
      queuedUndo.current.add(id);
      setDecisions(current => ({ ...current, [id]: { ...row, phase: "undoing" } }));
      return;
    }
    if (!receipt || !row.until || row.until <= Date.now() || writing.current.has(id)) return;
    writing.current.add(id);
    setDecisions(current => ({ ...current, [id]: { ...row, phase: "undoing", transaction: undefined } }));
    void attempt(() => undoConsoleModeration(code, id, receipt.token)).then(result => {
      writing.current.delete(id);
      setDecisions(current => ({
        ...current, [id]: "error" in result
          ? { ...row, phase: "undo-failed", error: result.error, until: Date.now() + PRESENTER_UNDO_MS }
          : { ...row, phase: "undone", transaction: result.transaction },
      }));
      if ("error" in result) router.refresh();
    });
  }

  function decisionActions(row: RowDecision | undefined) {
    if (!row) return null;
    const expired = row.until !== undefined && row.until <= now;
    if (expired && row.phase !== "undoing" && (!hold || row.error)) return null;
    if (row.error) return <span role="alert"><FieldError>{row.error}</FieldError></span>;
    const undoing = row.phase === "undoing";
    const done = row.phase === "committed";
    return <>
      <span role="status">{undoing ? "Undoing…" : row.phase === "undone" ? "Undone" : row.decision === "reject" ? "Rejected"
        : row.decision === "answer" ? "Marked answered" : "Approved"}</span>
      {((done && !expired) || row.phase === "writing") &&
        <MonoAction type="button" btn onClick={event => { if (event.detail <= 1) undo(row); }}><Icon glyph={Undo2} size={12} /> Undo</MonoAction>}
    </>;
  }

  function move(id: string, to: Question["status"], act: () => Promise<ActionResult>) {
    startMoving(async () => {
      moveOptimistic({ id, to });
      const result = await attempt(act);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setError(null);

    });
  }

  function ban(id: string, participantId: string) {
    startMoving(async () => {
      moveOptimistic({ id, to: "hidden" });
      const result = await attempt(() => banParticipant(code, participantId, id));
      if ("error" in result) { setError(result.error); return; }
      setError(null);
      setBannedUntil(result.bannedUntil ?? null);
    });
  }

  function closeComment(id: string) {
    setEditingComment(null);
    requestAnimationFrame(() => commentTriggers.current.get(id)?.focus());
  }

  function openDeletion(target: Question | "ai-rejected") {
    setDeleteError(null);
    setDeleteStatus(null);
    setDeletion(target);
  }

  function confirmDeletion(target: Question | "ai-rejected") {
    startMoving(async () => {
      setDeleteError(null);
      const bulk = target === "ai-rejected";
      const result = await attempt(() => bulk ? deleteAiRejectedQuestions(code) : deleteQuestion(code, target.id));
      if ("error" in result) {
        setDeleteError(result.error);
        return;
      }
      setDeleteStatus(bulk
        ? result.deleted === 0 ? "No AI-rejected questions were deleted."
          : result.deleted === 1 ? "Deleted 1 question rejected by AI." : `Deleted ${result.deleted} questions rejected by AI.`
        : result.deleted === 1 ? "Question deleted." : "That question is no longer available to delete.");
      // Clear the dialog's state in the same render as the result. Its close
      // event can arrive after that render, and an Overlay still told `open`
      // would show the dialog again over the result it should hand focus to.
      setDeletion(null);
      deleteDialog.current?.close();
    });
  }

  /* One overflow for the row's uncommon decisions. Start options precede
     Send back. The confirm-first ban keeps its independent permission
     and remains available on the AI-rejected recovery rows. */
  const questionMenu = (q: Question) => {
    const canDelete = canModerate && !audience;
    const canSendBack = canDelete && q.status === "approved";
    const canBanParticipant = canBan && !audience && Boolean(q.participantId);
    if (!canDelete && !canBanParticipant) return undefined;
    return <More disabled={pending}>
      {({ close, confirm }) => <>
        {canStart && canSendBack && <TimerStarts minutes={timing.minutes} next={q.id === timing.nextQuestionId}
          disabled={pending} onStart={minutes => {
            close();
            changeTime(q.id, { action: "start", minutes });
          }} />}
        {canSendBack && <MonoAction type="button" btn disabled={pending} onClick={() => {
          close();
          move(q.id, "pending", () => unapproveQuestion(code, q.id));
        }}><Icon glyph={Undo2} size={12} /> {QUESTION_CONTROLS.sendBack}</MonoAction>}
        {canBanParticipant && <MonoAction
          type="button"
          btn danger disabled={pending}
          onClick={() => confirm({
            label: "Confirm the ban",
            title: "Ban them from every room this workspace owns for 24 hours?",
            description: "Their existing questions and word cloud responses are hidden. They can take part again when the 24-hour ban ends.",
            action: <><Icon glyph={UserX} size={12} /> Ban</>,
            danger: true,
            onConfirm: () => ban(q.id, q.participantId!),
          })}
        >
          <Icon glyph={UserX} size={12} /> Ban participant
        </MonoAction>}
        {canDelete && <MonoAction type="button" btn danger disabled={pending} onClick={() => {
          close();
          openDeletion(q);
        }}><Icon glyph={Trash} size={12} /> Delete question…</MonoAction>}
      </>}
    </More>;
  };

  const banStatus = bannedUntil
    ? <PanelPane><PanelNote><span role="status">Participant banned. They can take part again {banTimeLeft(bannedUntil)}. Their existing questions stay hidden.</span></PanelNote></PanelPane>
    : null;
  const rejectedBlock = canModerate && !audience && !answeredView && (roomRejectedCount > 0 || rejectedRows.length > 0)
    ? <PanelDisclosure title={`Rejected by AI (${aiRejectedCount})`} hint="Only moderators and admins can see this list.">
      <PanelPane actions>
        <PanelNote>{roomRejectedCount > aiRejectedCount ? "Deletion includes questions rejected by AI in earlier sessions." : "Delete them when you have checked them."}</PanelNote>
        <Btn type="button" variant="danger" size="sm" tap disabled={pending || roomRejectedCount === 0} onClick={() => openDeletion("ai-rejected")}>
          <Icon glyph={Trash} size={14} /> {roomRejectedCount === 0 ? "Delete all…" : roomRejectedCount === 1 ? "Delete 1…" : `Delete all ${roomRejectedCount}…`}
        </Btn>
      </PanelPane>
      {rejectedRows.map(({ question: heldQuestion, minHeight }) => {
        const lookedUp = observed?.get(heldQuestion.id);
        const q = lookedUp ? { ...heldQuestion, ...lookedUp } : reconciled.get(heldQuestion.id) ?? heldQuestion;
        const decision = decisions[q.id];
        const available = q.status === "hidden" && q.moderationSource === "ai"
          && (decision?.error ? Boolean(lookedUp) : rejected.some(row => row.id === q.id));
        const receipt = decisionActions(decision);
        return <QRow key={q.id} rowRef={rowRef(q.id)} minHeight={minHeight} variant="pending" gutter={<Icon glyph={X} size={13} />} text={q.text}
        meta={<>{available && <Chip>Rejected by AI</Chip>}{q.byName && <By>{q.byName}</By>}<QuestionAge at={q.createdAt} /></>}
        actions={<>{receipt}{available && (!receipt || decision?.error) &&
          <MonoAction btn onClick={event => decide(event, q, "recover")}>
            <Icon glyph={ShieldCheck} size={12} /> {QUESTION_CONTROLS.approve}
          </MonoAction>}</>}
        vote={<VoteCount count={q.votes} />}
        menu={available && !receipt ? questionMenu(q) : undefined} />;
      })}
      {rejected.length > 0 && aiRejectedCount > rejected.length && <PanelPane><PanelNote>Showing the latest {rejected.length} rejected questions.</PanelNote></PanelPane>}
    </PanelDisclosure> : null;

  const bulk = deletion === "ai-rejected";
  const deleteTitle = bulk ? "Delete all questions rejected by AI?" : "Delete question?";
  let rank = rankFrom;

  return (
    <QuestionAgeClock>
      {error && <FieldError>{error}</FieldError>}
      {banStatus}
      <div ref={deleteReceipt} role="status" tabIndex={-1}>
        {deleteStatus && <PanelPane><PanelNote>{deleteStatus}</PanelNote></PanelPane>}
      </div>
      <div ref={listStart} className="feed-start" tabIndex={-1} />
      <div ref={list} className="feed-rows">
      {mainRows.length === 0 && <Empty>
        <EmptyTitle>{answeredView ? "No answered questions yet." : closed ? "No questions to show." : audience ? "No questions to show the room yet." : "The live queue is empty."}</EmptyTitle>
      </Empty>}
      {mainRows.map(({ question: heldQuestion, minHeight }, index) => {
        const lookedUp = observed?.get(heldQuestion.id);
        const current = decisions[heldQuestion.id]?.error && observed
          ? (lookedUp && { ...heldQuestion, ...lookedUp }) : reconciled.get(heldQuestion.id);
        const q = current ?? (lookedUp ? { ...heldQuestion, ...lookedUp } : heldQuestion);
        const decision = decisions[q.id];
        const available = (current || lookedUp) && q.status !== "hidden"
          && (answeredView ? q.status === "answered" : audience ? q.status === "approved" : q.status !== "answered")
          && (!decision?.error || Boolean(observed));
        const receipt = decisionActions(decision);
        const waiting = q.status === "pending";
        const answered = q.status === "answered";
        const editing = editingComment?.id === q.id;
        const currentStatus = current?.status ?? lookedUp?.status ?? (observed ? "deleted" : "checking");
        const departed = currentStatus === "hidden" || currentStatus === "deleted";
        const ranked = currentStatus === "approved" && takesRank(q.status);
        const timed = ranked && timer?.questionId === q.id;
        const deciding = timed && expired;
        const pinLabel = ranked && !timed ? questionPinLabel(q, upNextId, !closed) : null;
        const emailWaiting = available && waitingIds.has(q.id);
        const comment = q.answer?.trim() ? q.answer : null;
        const commentFirst = showEmail && order.waiting.has(q.id);
        const pin = !answered && <MonoAction btn className="mono-action--pin" aria-disabled={pending || undefined} onClick={() => {
          if (pending) return;
          holdOrder();
          startMoving(async () => {
            const result = await attempt(() => setPinned(code, q.id, !q.pinned));
            setError("error" in result ? result.error : null);
          });
        }}><Icon glyph={Pin} size={12} /> {QUESTION_CONTROLS[q.pinned ? "unpin" : "pin"]}</MonoAction>;
        if (ranked) rank += 1;

        return <Fragment key={q.id}>
          {divider > 0 && index === 0 && <EmailWaitingGroup count={waitingIds.size} approving={approving} />}
          {divider > 0 && index === divider && <QuestionGroup secondary>Other questions</QuestionGroup>}
          <QRow
            rowRef={rowRef(q.id)}
            minHeight={minHeight}
            variant={q.pinned && ranked ? "pinned" : answered ? "answered" : waiting ? "pending" : undefined}
            gutter={departed ? <Icon glyph={X} size={13} />
              : waiting ? <Icon glyph={Hourglass} size={13} /> : answered ? <Icon glyph={Check} size={13} />
              : ranked ? pad(rank) : null}
            text={q.text}
            pinMeta={ranked && !emailWaiting && !timed}
            answer={(comment || editing) ? <QuestionAnswer code={code} questionId={q.id} body={comment}
              answered={answered} editing={editing} currentStatus={currentStatus}
              startedAnswered={editingComment?.startedAnswered} onClose={() => closeComment(q.id)} /> : undefined}
            meta={
              <>
                {timed && <TimerMarker timer={timer}>
                  {deciding && canTime && available && !editing && !receipt && timing.startedMinutes &&
                    <TimerDecision timer={timer} minutes={timing.startedMinutes} disabled={pending}
                      onKeep={() => changeTime(q.id, { action: "keepGoing", roundId: timer.roundId })}
                      onMove={event => decide(event, q, "answer")} />}
                </TimerMarker>}
                {pinLabel && (
                  <Chip>
                    <Icon glyph={Pin} size={10} /> {pinLabel}
                  </Chip>
                )}
                {answered && <AnsweredQuestion at={q.answeredAt} />}
                {waiting && available && <WaitingForYou at={q.createdAt} />}
                {emailWaiting && <EmailWaitingMark />}
                {departed && !editing && !receipt && <Chip>{currentStatus === "deleted" ? "Deleted" : "Hidden"}</Chip>}
                {!deciding && q.byName && <By>{q.byName}</By>}
                {!deciding && !answered && !(waiting && available) && <QuestionAge at={q.createdAt} />}
              </>
            }
            actions={
              canModerate && !audience && !editing ? (
                <>
                  {receipt}
                  {available && (!receipt || decision?.error) && (waiting ? (
                    <>
                      {/* The waiting row's one small primary: Approve is what the
                          row exists for, and Reject stays the plain secondary
                          (owner, `2026-11-07`, design review call 4). Only while
                          the room is taking questions: a closed console's
                          primary is Reopen, and whether it should offer Approve
                          at all is the owner's open question. */}
                      {closed ? <MonoAction btn onClick={event => decide(event, q, "approve")}>
                        <Icon glyph={ShieldCheck} size={12} /> {QUESTION_CONTROLS.approve}
                      </MonoAction> : <Btn variant="primary" size="sm" tap onClick={event => decide(event, q, "approve")}
                      >
                        <Icon glyph={ShieldCheck} size={12} /> {QUESTION_CONTROLS.approve}
                      </Btn>}
                      <MonoAction
                        btn onClick={event => decide(event, q, "reject")}
                      >
                        <Icon glyph={X} size={12} /> {QUESTION_CONTROLS.reject}
                      </MonoAction>
                    </>
                  ) : <>
                    {canStart && ranked && q.id === timing.nextQuestionId && <TimerStart minutes={timing.minutes} disabled={pending}
                      onClick={() => changeTime(q.id, { action: "start", minutes: timing.minutes })} />}
                    {timed && !expired && canTime && <TimerTools disabled={pending}
                      onAdd={() => changeTime(q.id, { action: "addMinute", roundId: timer.roundId })}
                      onStop={() => changeTime(q.id, { action: "stop", roundId: timer.roundId })} />}
                    {!commentFirst && pin}
                    <MonoAction ref={node => {
                      if (node) commentTriggers.current.set(q.id, node);
                      else commentTriggers.current.delete(q.id);
                    }} btn disabled={pending || Boolean(editingComment)} onClick={() => {
                      holdOrder();
                      setEditingComment({ id: q.id, startedAnswered: answered });
                    }}>
                      <Icon glyph={comment ? MessageSquareText : MessageSquarePlus} size={12} /> {comment ? "Edit comment" : QUESTION_CONTROLS.comment}
                    </MonoAction>
                    {!deciding && <MonoAction btn disabled={pending} onClick={event => timed ? decide(event, q, "answer") : move(q.id, answered ? "approved" : "answered",
                      () => answered ? markUnanswered(code, q.id) : markAnswered(code, q.id))}>
                      <Icon glyph={answered ? Undo2 : Check} size={12} /> {answered ? QUESTION_CONTROLS.markUnanswered : QUESTION_CONTROLS.markAnswered}
                    </MonoAction>}
                    {commentFirst && pin}
                  </>)}
                </>
              ) : undefined
            }
            vote={currentStatus === "deleted" ? null : <VoteCount count={q.votes} />}
            menu={available && !editing && !receipt ? questionMenu(q) : undefined}
          />
        </Fragment>;
      })}
      {rejectedBlock}
      </div>
      {visible.length > 0 && atEnd && <p className="feed-end">{answeredView ? "That’s every answered question so far." : closed ? "That’s every question in this view." : audience
        ? "That’s every question visible to the room so far. When more become visible, a button at the bottom of the screen shows how many."
        : "That’s every question in this view. When the room asks more, a button at the bottom of the screen shows how many."}</p>}
      {arrivals}
      <Overlay ref={deleteDialog} presentation="dialog" open={canModerate && !audience && deletion !== null}
        label={deleteTitle} describedBy={deleteDescription} title={<PanelTitle>{deleteTitle}</PanelTitle>}
        undismissable={pending} closeDisabled={pending} onClose={() => {
          setDeletion(null);
          requestAnimationFrame(() => {
            if (document.activeElement === document.body) listStart.current?.focus({ preventScroll: true });
          });
        }}>
        {deletion && <>
          <div id={deleteDescription}>
            <Stack gap="var(--s-3)">
              {bulk
                ? <PanelNote>Every question still rejected by AI in this room will be removed for everyone, with its votes and any host comment. Questions someone has approved will stay.</PanelNote>
                : <>
                  <PanelNote><strong>“{deletion.text}”</strong> will be removed for everyone, with its {deletion.votes} {deletion.votes === 1 ? "vote" : "votes"} and any host comment.</PanelNote>
                  {canBan && deletion.participantId && <PanelNote>Deleting doesn’t ban whoever asked it. To ban them, choose Ban participant first.</PanelNote>}
                  {deletion.status === "approved" && <PanelNote>To keep the question but take it off the wall, use {QUESTION_CONTROLS.sendBack}.</PanelNote>}
                </>}
              <PanelNote>Report and future exports count what remains. {emailConfigured && "A Q&A copy already emailed to the host stays unchanged. "}Deletion is permanent.</PanelNote>
            </Stack>
          </div>
          {deleteError && <FieldError>{deleteError}</FieldError>}
          <Cluster>
            <Btn type="button" variant="ghost" size="sm" tap data-overlay-autofocus disabled={pending} onClick={() => deleteDialog.current?.close()}>Cancel</Btn>
            <Btn type="button" variant="danger" size="sm" tap disabled={pending} onClick={() => confirmDeletion(deletion)}>
              <Icon glyph={Trash} size={14} /> {pending ? "Deleting…" : bulk ? "Delete all" : "Delete question"}
            </Btn>
          </Cluster>
        </>}
      </Overlay>
    </QuestionAgeClock>
  );
}

/** A rejected question leaves the list; anything else changes its state in
 *  place, so the row a moderator just acted on does not jump before the server
 *  has agreed. */
function applyMove(
  state: Question[],
  move: { id: string; to: Question["status"] },
): Question[] {
  if (move.to === "hidden") return state.filter((q) => q.id !== move.id);
  return state.map((q) => (q.id === move.id ? { ...q, status: move.to, pinned: move.to === "approved" && q.pinned } : q));
}

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
