"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Btn, Cluster, Overlay, PanelNote, PanelPane, PanelSubtitle, PanelTitle, Stack, type OverlayHandle } from "@/components/kit";
import type { AnswerCounts, AnswerPreview, SendResult } from "@/lib/answer-mail/send";
import { ANSWER_EMAIL, HOST_MODERATE } from "@/lib/room-copy";
import { QuestionAnswer } from "./QuestionAnswer";

const answers = (n: number) => n === 1 ? "1 new answer" : n + " new answers";
const people = (n: number) => n === 1 ? "1 person" : n + " people";

export function sendSummary({ sent, sentAnswers, failed, failedAnswers, skipped, configurationError }: SendResult) {
  if (!sent && !failed && !skipped) return "No new answers were ready. Nothing was sent.";
  let summary = sent
    ? `Sent ${answers(sentAnswers)} to ${people(sent)}.`
    : failed ? "We couldn’t confirm that any emails were sent." : "Nothing was sent.";
  if (skipped) summary += ` ${people(skipped)} couldn’t receive email. Their answers are no longer counted.`;
  if (!failed) return summary;
  const one = failedAnswers === 1;
  summary += ` ${failedAnswers} ${one ? "answer" : "answers"} for ${people(failed)} ${one ? "is" : "are"} still counted.`;
  return configurationError
    ? summary + " Email isn’t working. Contact support before trying again."
    : summary + " Choose Send again to retry. If an email went through without confirmation, it may arrive twice.";
}

export function SendAnswers({ code, name, counts }: { code: string; name: string; counts: AnswerCounts }) {
  const router = useRouter();
  const dialog = useRef<OverlayHandle>(null);
  const description = useId();
  const [preview, setPreview] = useState<AnswerPreview | null>(null);
  const [refusal, setRefusal] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, startLoading] = useTransition();
  const [sending, startSending] = useTransition();
  const url = "/rooms/" + code + "/answer-send";

  function review() {
    if (loading || sending) return;
    setNotice("");
    setRefusal("");
    startLoading(async () => {
      try {
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) throw new Error();
        const current: AnswerPreview = await response.json();
        if (current.answers) return setPreview(current);
        setNotice("No new answers are ready.");
      } catch {
        setNotice("Couldn’t check which answers are ready. Refresh and try again.");
      }
      router.refresh();
    });
  }

  function send() {
    if (!preview || sending) return;
    startSending(async () => {
      try {
        const response = await fetch(url, { method: "POST" });
        if (response.status === 429) {
          if (response.headers.has("Retry-After")) {
            return setRefusal("Please wait a minute and try again.");
          }
          const { limit } = await response.json();
          if (limit === "workspace") return setRefusal("AskOne's daily email limit is reached. Try again tomorrow.");
          if (limit === "global") return setRefusal("AskOne has paused answer email for today.");
        }
        if (!response.ok) throw new Error();
        setNotice(sendSummary(await response.json()));
      } catch {
        setNotice("Couldn’t confirm what was sent. Check the count again in a minute.");
      }
      dialog.current?.close();
      router.refresh();
    });
  }

  return <PanelPane divided>
    <Stack gap="var(--s-2)">
      {/* The heading stays with nothing ready: the note below names it (B2 newcomer pass). */}
      <Cluster className="cluster--summary">
        <Stack gap="var(--s-1)">
          <PanelSubtitle>{ANSWER_EMAIL.send}</PanelSubtitle>
          <p>{counts.answers > 0 ? `${answers(counts.answers)} for ${people(counts.people)}` : "No new answers to send"}</p>
        </Stack>
        {counts.answers > 0 && <Btn type="button" variant="ghost" tap aria-haspopup="dialog" aria-disabled={loading || sending}
          onClick={review}>{loading ? "Checking…" : "Send " + answers(counts.answers)}</Btn>}
      </Cluster>
      <PanelNote>{HOST_MODERATE}</PanelNote>
      {notice && <p role="status">{notice}</p>}
    </Stack>
    <Overlay ref={dialog} presentation="dialog" open={preview !== null} label={ANSWER_EMAIL.send}
      describedBy={description} undismissable={sending} closeDisabled={sending} onClose={() => setPreview(null)}
      title={preview && <PanelTitle>Send {answers(preview.answers)} to {people(preview.people)}?</PanelTitle>}>
      {preview && <>
        <div className="overlay__body" role="region" aria-label="Questions and answers" tabIndex={0}>
          <Stack>
            <p id={description}>Each person gets only their own questions from “{name}” and the written answers ready when you press Send.</p>
            <ul className="stack" role="list">
              {preview.questions.map(({ question, answer }, index) => (
                <li key={index}>
                  <p className="qrow__text">{question}</p>
                  <QuestionAnswer body={answer} answered={false} />
                </li>
              ))}
            </ul>
          </Stack>
        </div>
        {refusal ? <p role="alert">{refusal}</p> : <PanelNote>You can’t recall a sent email. Editing an answer later won’t send it again.</PanelNote>}
        <Cluster>
          {!refusal && <Btn type="button" variant="primary" tap disabled={sending} onClick={send}>{sending ? "Sending…" : "Send"}</Btn>}
          <Btn type="button" variant="ghost" tap disabled={sending} data-overlay-autofocus onClick={() => dialog.current?.close()}>{refusal ? "Close" : "Cancel"}</Btn>
        </Cluster>
      </>}
    </Overlay>
  </PanelPane>;
}
