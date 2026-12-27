"use client";

import { useRef, useState, useTransition } from "react";
import { ArrowRight, Check, Hourglass, MessageSquarePlus, Minus, Trash } from "lucide-react";
import { deleteQuestion, moveQuestionToCurrentSession } from "@/app/actions";
import { By, Chip, Empty, EmptyTitle, FieldError, Icon, MonoAction, More, PanelNote, PanelPane, QRow, QuestionGroup, VoteCount } from "@/components/kit";
import { attempt } from "@/lib/action-call";
import { pluralLabel } from "@/lib/format";
import { sessionDisplayDay } from "@/lib/room-schedule";
import type { ConsoleQuestion, EarlierPage } from "@/lib/rooms";
import { EmailWaitingMark } from "./AnswerEmailControls";
import { QuestionAnswer } from "./QuestionAnswer";

export function EarlierQuestions({ page, zone, moderate }: {
  page?: EarlierPage;
  zone: string | null;
  moderate?: { code: string; organization: string; currentSessionId: string | null };
}) {
  const [editor, setEditor] = useState<{ questionId: string; page: EarlierPage }>();
  const [notice, setNotice] = useState("");
  // Keep the draft and its row if a refresh brings a concurrent deletion.
  // Saving still checks the current row on the server.
  const held = moderate ? editor : undefined;
  const shown = held?.page ?? page;
  return <>
    {moderate && notice && <PanelPane><PanelNote><span role="status">{notice}</span></PanelNote></PanelPane>}
    {!shown?.groups.length ? <Empty><EmptyTitle>No earlier questions on this page.</EmptyTitle></Empty>
    : shown.groups.map(group => <section key={group.sessionId}>
      <QuestionGroup note={`${group.questionCount} ${pluralLabel(group.questionCount, "question")} · ${group.answered} answered`}>
        {zone ? <>Session of {sessionDisplayDay(group.startedAt, zone)}</> : "Earlier session"}
      </QuestionGroup>
      {group.questions.map(question => <EarlierQuestionRow key={question.id} question={question} code={moderate?.code}
        moveFor={moderate?.currentSessionId && moderate.currentSessionId !== group.sessionId ? moderate.organization : undefined}
        onNotice={setNotice}
        editing={held?.questionId === question.id} busy={!!held}
        onEdit={() => setEditor({ questionId: question.id, page: shown })} onClose={() => setEditor(undefined)} />)}
    </section>)}
    {!!shown?.groups.length && !shown.nextCursor && <p className="feed-end">That’s every earlier session.</p>}
  </>;
}

function EarlierQuestionRow({ question, code, moveFor, onNotice, editing, busy, onEdit, onClose }: {
  question: ConsoleQuestion;
  code?: string;
  moveFor?: string;
  onNotice: (message: string) => void;
  editing: boolean;
  busy: boolean;
  onEdit: () => void;
  onClose: () => void;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const commentTrigger = useRef<HTMLButtonElement>(null);
  const answered = question.status === "answered";
  const waiting = question.status === "pending";
  const emailWaiting = !!code && question.emailWaiting;

  function act(action: "delete" | { organization: string }) {
    if (!code) return;
    setError(null);
    onNotice("");
    start(async () => {
      const result = action === "delete"
        ? await attempt(() => deleteQuestion(code, question.id))
        : await attempt(() => moveQuestionToCurrentSession(code, { organization: action.organization, questionId: question.id }));
      if ("error" in result) setError(result.error);
      else if (action !== "delete") onNotice("Question moved to the current session.");
    });
  }

  return <QRow
    variant={answered ? "answered" : waiting ? "pending" : undefined}
    gutter={<Icon glyph={answered ? Check : waiting ? Hourglass : Minus} size={13} />}
    text={question.text}
    answer={question.answer || editing ? <QuestionAnswer code={code} questionId={question.id} body={question.answer}
      answered={answered} currentStatus={question.status} editing={editing} earlier
      onClose={() => {
        onClose();
        requestAnimationFrame(() => commentTrigger.current?.focus());
      }} /> : undefined}
    meta={<>
      <Chip>{answered ? "Answered" : waiting ? "Not shown at session end" : "Not answered"}</Chip>
      {emailWaiting && <EmailWaitingMark />}
      {question.byName && <By>{question.byName}</By>}
    </>}
    actions={error || (emailWaiting && !editing) ? <>
      {error && <FieldError>{error}</FieldError>}
      {emailWaiting && !editing && <MonoAction btn ref={commentTrigger} disabled={busy || pending} onClick={onEdit}>
        <Icon glyph={MessageSquarePlus} size={12} /> Comment
      </MonoAction>}
    </> : undefined}
    vote={<VoteCount count={question.votes} />}
    menu={code && !editing ? <More disabled={pending || busy}>
      {({ close, confirm }) => <>
        {moveFor && <MonoAction btn onClick={() => { close(); act({ organization: moveFor }); }}>
          <Icon glyph={ArrowRight} size={12} /> Move to the current session
        </MonoAction>}
        <MonoAction btn danger onClick={() => confirm({
          label: "Delete question?",
          title: "Delete question?",
          description: <>“{question.text}” will be permanently removed, with its votes and any host comment.</>,
          action: <><Icon glyph={Trash} size={14} /> Delete question</>,
          danger: true,
          onConfirm: () => act("delete"),
        })}><Icon glyph={Trash} size={12} /> Delete question…</MonoAction>
      </>}
    </More> : undefined}
  />;
}
