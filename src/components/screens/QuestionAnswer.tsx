"use client";

import { useEffect, useState, useTransition, type KeyboardEvent } from "react";
import { Eye, MessageSquareText } from "lucide-react";
import { saveQuestionAnswer } from "@/app/actions";
import { Btn, Cluster, FieldCount, FieldError, FieldInput, Icon, Label } from "@/components/kit";
import { attempt } from "@/lib/action-call";
import { MAX_QUESTION_ANSWER } from "@/lib/limits";
import { commentAvailability } from "@/lib/console-moderation";
import type { QuestionStatus } from "@/lib/rooms";

/** The same plain-text host comment on every question surface. The moderator
 * row owns the trigger because its position must stay in the action line,
 * independent of how much text the host wrote. */
export function QuestionAnswer({
  code,
  questionId,
  body,
  answered,
  editing = false,
  onClose,
  currentStatus,
  startedAnswered = answered,
  earlier = false,
}: {
  code?: string;
  questionId?: string;
  body: string | null;
  answered: boolean;
  editing?: boolean;
  onClose?: () => void;
  currentStatus?: QuestionStatus | "deleted" | "checking";
  startedAnswered?: boolean;
  earlier?: boolean;
}) {
  const [draft, setDraft] = useState(body ?? "");
  const [error, setError] = useState<string | null>(null);
  const [intent, setIntent] = useState<"comment" | "answered" | "remove" | null>(null);
  const [pending, start] = useTransition();
  const unpublished = earlier && currentStatus === "pending";
  const { canSave, note } = unpublished ? { canSave: true, note: null }
    : commentAvailability(currentStatus ?? (answered ? "answered" : "approved"), startedAnswered);

  // Start from the saved text when the editor opens, and only then. A poll
  // that brings a colleague's newer comment must not overwrite what this
  // host is typing; their Save decides which version stands.
  useEffect(() => {
    if (!editing) return;
    setDraft(body ?? "");
    setError(null);
    setIntent(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deliberately on open only
  }, [editing]);

  if (!body && !editing) return null;

  function close() {
    if (pending) return;
    setError(null);
    onClose?.();
  }

  function save(markAnswered: boolean, value = draft, nextIntent: "comment" | "answered" | "remove" = "comment") {
    if (!code || !questionId || pending || !canSave) return;
    setError(null);
    setIntent(nextIntent);
    start(async () => {
      const result = await attempt(() => saveQuestionAnswer(code, questionId, value, markAnswered, unpublished));
      if ("error" in result) {
        setError(result.error);
        setIntent(null);
        return;
      }
      onClose?.();
    });
  }

  function shortcuts(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      save(false);
    }
  }

  return <div className={`qrow__comment${answered ? " qrow__comment--answered" : ""}`}>
    {editing && code && questionId ? <form className="qrow__comment-form" aria-label="Edit comment"
      onKeyDown={shortcuts} onSubmit={event => { event.preventDefault(); save(false); }}>
      <label className="field__group">
        <Label>{unpublished ? "Private reply by email" : "Comment for the room"}</Label>
        <FieldInput autoFocus rows={3} value={draft} maxLength={MAX_QUESTION_ANSWER}
          disabled={pending} onChange={event => setDraft(event.target.value)} />
      </label>
      <div className="field__meta">
        {canSave && <span className="qrow__comment-hint"><Icon glyph={Eye} size={12} /> {unpublished
          ? "Send answers delivers this reply to the person who asked. Their question stays private."
          : earlier ? "Readers can see this comment beside the question in Earlier."
            : `Everyone in the room sees this on phones and on the wall.${!answered ? " Saving it does not mark the question answered." : ""}`}</span>}
        <FieldCount full={draft.length >= MAX_QUESTION_ANSWER}>{draft.length}/{MAX_QUESTION_ANSWER}</FieldCount>
      </div>
      {note && <span className="qrow__comment-hint" role="status">{note}</span>}
      <Cluster>
        <Btn variant="primary" size="sm" tap type="submit" disabled={pending || !canSave}>
          {pending && intent === "comment" ? "Saving…" : "Save comment"}
        </Btn>
        {!earlier && !answered && canSave && <Btn variant="ghost" size="sm" tap type="button" disabled={pending}
          onClick={() => save(true, draft, "answered")}>
          {pending && intent === "answered" ? "Saving…" : "Save and mark answered"}
        </Btn>}
        {/* Ghost, not quiet: beside a ghost secondary a quiet Cancel reads as
            loose text (`design/README.md`, button hierarchy). */}
        <Btn variant="ghost" size="sm" tap type="button" disabled={pending} onClick={close}>Cancel</Btn>
        {!earlier && body && canSave && <Btn className="push" variant="ghost" size="sm" tap type="button" disabled={pending}
          onClick={() => save(false, "", "remove")}>
          {pending && intent === "remove" ? "Saving…" : "Remove comment"}
        </Btn>}
      </Cluster>
      {error && <FieldError>{error}</FieldError>}
    </form> : <>
      <Label><Icon glyph={MessageSquareText} size={12} /> From the host</Label>
      <p className="qrow__comment-text">{body}</p>
    </>}
  </div>;
}
