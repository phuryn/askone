"use client";

import { useEffect, useId, useOptimistic, useRef, useState, useTransition } from "react";
import { ArrowUp, Check, Hourglass, MessageSquarePlus, MessageSquareText, Pin, ShieldCheck, Trash, Undo2, UserX, X } from "lucide-react";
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
  Stack,
  VoteCount,
  type OverlayHandle,
} from "@/components/kit";
import {
  markAnswered, markUnanswered, setPinned,
  approveQuestion,
  banParticipant,
  deleteAiRejectedQuestions,
  deleteQuestion,
  rejectQuestion,
  unapproveQuestion,
  type ActionResult,
} from "@/app/actions";
import { attempt } from "@/lib/action-call";
import type { Question } from "@/lib/rooms";
import { takesRank, type FeedOptions, type MemberFeedView } from "@/lib/feed";
import { rankQuestions } from "@/lib/question-order";
import { banTimeLeft } from "@/lib/ban";
import { newQuestionsLabel, splitArrivals } from "@/lib/question-arrivals";
import { QuestionAnswer } from "./QuestionAnswer";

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
 *  Top puts waiting questions first whatever their votes: this is a queue to
 *  work down, and the room has not voted on them yet. Recent retains the public
 *  room's chronological order. Audience mode removes every moderation control. */
export function ModeratedQuestions({
  code,
  questions,
  aiRejectedQuestions = [],
  aiRejectedCount = 0,
  canModerate,
  canBan,
  closed = false,
  sort = "top",
  view = "moderate",
  atEnd = false,
  rankFrom = 0,
}: {
  code: string;
  questions: Question[];
  aiRejectedQuestions?: Question[];
  aiRejectedCount?: number;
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
  const [editingComment, setEditingComment] = useState<string | null>(null);
  const [deletion, setDeletion] = useState<Question | "ai-rejected" | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteStatus, setDeleteStatus] = useState<string | null>(null);
  const deleteDialog = useRef<OverlayHandle>(null);
  const deleteReceipt = useRef<HTMLDivElement>(null);
  const deleteDescription = useId();
  const commentTriggers = useRef(new Map<string, HTMLButtonElement>());
  const [optimistic, moveOptimistic] = useOptimistic(questions, applyMove);
  const [rejected, removeRejected] = useOptimistic(aiRejectedQuestions,
    (state, id: string) => state.filter(question => question.id !== id));
  const audience = view === "audience";
  const answeredView = view === "answered";
  const visible = optimistic.filter(q => q.status !== "hidden" && (answeredView
    ? q.status === "answered"
    : audience ? q.status === "approved" : q.status !== "answered"));

  // Arrivals wait behind a count instead of pushing the queue down under the
  // moderator's pointer (`src/lib/question-arrivals.ts`). HostRoom keys this
  // component by view, sort and page, so each of those starts with all known.
  const [known, setKnown] = useState<ReadonlySet<string>>(() => new Set(questions.map(q => q.id)));
  const { shown, held } = splitArrivals(visible, known);
  const shownUnknown = shown.filter(q => !known.has(q.id)).map(q => q.id).join(",");
  useEffect(() => {
    // An empty queue shows its first arrivals at once. Remember them, or the
    // next arrival would be inserted above them instead of held.
    if (shownUnknown) setKnown(prev => new Set([...prev, ...shownUnknown.split(",")]));
  }, [shownUnknown]);
  const listStart = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The trigger can disappear with its question or the entire recovery list.
    // Bring the result into view even when that list followed a long queue.
    if (deleteStatus) deleteReceipt.current?.focus();
  }, [deleteStatus]);

  function reveal() {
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
    {held.length > 0 && <Btn variant="primary" size="sm" tap type="button" onClick={reveal}>
      {newQuestionsLabel(held.length)} <Icon glyph={ArrowUp} size={14} />
    </Btn>}
  </div>;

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
      const result = await attempt(() => banParticipant(code, participantId));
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

  /* One overflow for the row's uncommon decisions. Send back comes first on an
     approved question; the confirm-first ban keeps its independent permission
     and remains available on the AI-rejected recovery rows. */
  const questionMenu = (q: Question) => {
    const canDelete = canModerate && !audience;
    const canSendBack = canDelete && q.status === "approved";
    const canBanParticipant = canBan && !audience && Boolean(q.participantId);
    if (!canDelete && !canBanParticipant) return undefined;
    return <More disabled={pending}>
      {({ close, confirm }) => <>
        {canSendBack && <MonoAction type="button" btn disabled={pending} onClick={() => {
          close();
          setEditingComment(null);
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
  const rejectedBlock = canModerate && !audience && !answeredView && aiRejectedCount > 0
    ? <PanelDisclosure title={`Rejected by AI (${aiRejectedCount})`} hint="Only moderators and admins can see this list.">
      <PanelPane actions>
        <PanelNote>Delete them when you have checked them.</PanelNote>
        <Btn type="button" variant="danger" size="sm" tap disabled={pending} onClick={() => openDeletion("ai-rejected")}>
          <Icon glyph={Trash} size={14} /> {aiRejectedCount === 1 ? "Delete 1…" : `Delete all ${aiRejectedCount}…`}
        </Btn>
      </PanelPane>
      {rejected.map(q => <QRow key={q.id} variant="pending" gutter={<Icon glyph={X} size={13} />} text={q.text}
        meta={<><Chip>Rejected by AI</Chip>{q.byName && <By>{q.byName}</By>}</>}
        actions={<MonoAction btn disabled={pending} onClick={() => startMoving(async () => {
          // The moderator's own recovery is not an arrival: it joins the queue
          // in place rather than waiting behind the count it would otherwise add.
          setKnown(prev => new Set(prev).add(q.id));
          removeRejected(q.id);
          const result = await attempt(() => approveQuestion(code, q.id));
          setError("error" in result ? result.error : null);
        })}><Icon glyph={ShieldCheck} size={12} /> {QUESTION_CONTROLS.approve}</MonoAction>}
        vote={<VoteCount count={q.votes} />}
        menu={questionMenu(q)} />)}
      {rejected.length > 0 && aiRejectedCount > rejected.length && <PanelPane><PanelNote>Showing the latest {rejected.length} rejected questions.</PanelNote></PanelPane>}
    </PanelDisclosure> : null;

  const bulk = deletion === "ai-rejected";
  const deleteTitle = bulk ? "Delete all questions rejected by AI?" : "Delete question?";
  let rank = rankFrom;

  return (
    <>
      {error && <FieldError>{error}</FieldError>}
      {banStatus}
      <div ref={deleteReceipt} role="status" tabIndex={-1}>
        {deleteStatus && <PanelPane><PanelNote>{deleteStatus}</PanelNote></PanelPane>}
      </div>
      <div ref={listStart} className="feed-start" tabIndex={-1} />
      {visible.length === 0 && <Empty>
        <EmptyTitle>{answeredView ? "No answered questions yet." : closed ? "No questions to show." : audience ? "No questions to show the room yet." : "The live queue is empty."}</EmptyTitle>
      </Empty>}
      {rankQuestions(shown, sort).map((q) => {
        const waiting = q.status === "pending";
        const answered = q.status === "answered";
        const editing = editingComment === q.id;
        if (takesRank(q.status)) rank += 1;

        return (
          <QRow
            key={q.id}
            variant={q.pinned ? "pinned" : answered ? "answered" : waiting ? "pending" : undefined}
            gutter={waiting ? <Icon glyph={Hourglass} size={13} /> : answered ? <Icon glyph={Check} size={13} /> : pad(rank)}
            text={q.text}
            answer={(q.answer || editing) ? <QuestionAnswer code={code} questionId={q.id} body={q.answer}
              answered={answered} editing={editing} onClose={() => closeComment(q.id)} /> : undefined}
            meta={
              <>
                {q.pinned && (
                  <Chip>
                    <Icon glyph={Pin} size={10} /> {closed ? "Pinned" : "Up next"}
                  </Chip>
                )}
                {answered && <Chip tone="answered">Answered</Chip>}
                {waiting && <Chip tone="live">Waiting for you</Chip>}
                {q.byName && <By>{q.byName}</By>}
              </>
            }
            actions={
              canModerate && !audience && !editing ? (
                <>
                  {waiting ? (
                    <>
                      {/* The waiting row's one small primary: Approve is what the
                          row exists for, and Reject stays the plain secondary
                          (owner, `2026-11-07`, design review call 4). Only while
                          the room is taking questions: a closed console's
                          primary is Reopen, and whether it should offer Approve
                          at all is the owner's open question. */}
                      {closed ? <MonoAction btn disabled={pending}
                        onClick={() => move(q.id, "approved", () => approveQuestion(code, q.id))}>
                        <Icon glyph={ShieldCheck} size={12} /> {QUESTION_CONTROLS.approve}
                      </MonoAction> : <Btn variant="primary" size="sm" tap disabled={pending}
                        onClick={() =>
                          move(q.id, "approved", () => approveQuestion(code, q.id))
                        }
                      >
                        <Icon glyph={ShieldCheck} size={12} /> {QUESTION_CONTROLS.approve}
                      </Btn>}
                      <MonoAction
                        btn disabled={pending}
                        onClick={() => move(q.id, "hidden", () => rejectQuestion(code, q.id))}
                      >
                        <Icon glyph={X} size={12} /> {QUESTION_CONTROLS.reject}
                      </MonoAction>
                    </>
                  ) : null}
                  {!waiting && <>
                    {!answered && <MonoAction btn disabled={pending} onClick={() => startMoving(async () => {
                      const result = await attempt(() => setPinned(code, q.id, !q.pinned));
                      setError("error" in result ? result.error : null);
                    })}><Icon glyph={Pin} size={12} /> {q.pinned ? "Unpin" : QUESTION_CONTROLS.pin}</MonoAction>}
                    <MonoAction ref={node => {
                      if (node) commentTriggers.current.set(q.id, node);
                      else commentTriggers.current.delete(q.id);
                    }} btn disabled={pending} onClick={() => setEditingComment(q.id)}>
                      <Icon glyph={q.answer ? MessageSquareText : MessageSquarePlus} size={12} /> {q.answer ? "Edit comment" : "Comment"}
                    </MonoAction>
                    <MonoAction btn disabled={pending} onClick={() => move(q.id, answered ? "approved" : "answered",
                      () => answered ? markUnanswered(code, q.id) : markAnswered(code, q.id))}>
                      <Icon glyph={answered ? Undo2 : Check} size={12} /> {answered ? QUESTION_CONTROLS.markUnanswered : QUESTION_CONTROLS.markAnswered}
                    </MonoAction>
                  </>}
                </>
              ) : undefined
            }
            vote={<VoteCount count={q.votes} />}
            menu={questionMenu(q)}
          />
        );
      })}
      {rejectedBlock}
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
              <PanelNote>Report and future exports count what remains. A close email already sent keeps its copy. Deletion is permanent.</PanelNote>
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
    </>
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
