import { Check } from "lucide-react";
import type { TimedQuestion } from "@/lib/question-timer";
import { TimerMarker, useTimerSeconds } from "./QuestionTimer";
import { votesEach } from "@/lib/room-discussion";
import type { ReactNode } from "react";
import { RoomBrand, RoomLogo } from "@/components/kit/RoomBrand";
import {
  Icon,
  Label,
  Marquee,
  Meter,
  Projector,
  ProjectorBase,
  ProjectorEmpty,
  ProjectorEnded,
  ProjectorFoot,
  ProjectorList,
  ProjectorMain,
  ProjectorQuestion,
  ProjectorQuestionSpace,
  ProjectorSide,
  ProjectorTitle,
  ProjectorUrl,
  Qr,
  Screen,
  Survey,
} from "@/components/kit";
import type { JoinCode } from "@/lib/qr";
import type { Question, PublicRoom } from "@/lib/rooms";
import { questionPinLabel, rankQuestions } from "@/lib/question-order";
import { publicSurveyDisplay, type PublicSurvey } from "@/lib/surveys";
import { QuestionAge, QuestionAgeClock } from "./QuestionAge";

/** Screen 3 · the projector. The room as the back row reads it: the top
 *  questions, the join code, and nothing to touch.
 *
 *  Ranking follows the room — Now, then pins and votes, then answers.
 *  It re-reads itself every few seconds so the wall keeps up with
 *  the phones. */
const SHOWN = 8;

export function projectorSlots(compact: boolean, hasSurveys: boolean) {
  return compact ? (hasSurveys ? 1 : 3) : hasSurveys ? 5 : SHOWN;
}

export type ProjectorRow = { id: string; question?: Question; minHeight?: number };

/** Host comments stay beneath their question. An open question's two-line wall
 * preview always costs two slots; an answered question shows the full text and
 * keeps the length-based cost. With no comment every item still costs one,
 * preserving the shipped order and occupancy exactly. */
export function projectorQuestions(questions: Question[], slots: number, nowId?: string): Question[] {
  const ordered = rankQuestions(questions, "top", false, nowId);
  const shown: Question[] = [];
  let occupied = 0;
  for (const question of ordered) {
    // Both comment costs are capped at the budget, so the first question
    // always fits: the Meet/Zoom stage has one slot while a survey is up, and
    // an uncapped two made commenting on the question on screen empty the
    // stage and put "The queue is empty" in front of the call (round 1a).
    const cost = question.answer
      ? question.status === "answered"
        ? Math.min(slots, Math.max(2, Math.ceil((question.text.length + question.answer.length) / 150)))
        : Math.min(slots, 2)
      : 1;
    if (occupied + cost > slots) break;
    shown.push(question);
    occupied += cost;
  }
  return shown;
}

export function ProjectorScreen({
  room,
  questions,
  upNextId = null,
  timer,
  surveys,
  code,
  compact = false,
  presenter,
}: {
  room: PublicRoom;
  questions: Question[];
  upNextId?: string | null;
  timer?: TimedQuestion;
  surveys: PublicSurvey[];
  code: JoinCode;
  compact?: boolean;
  presenter?: {
    rows: ProjectorRow[];
    bar: ReactNode;
    toast: ReactNode;
    controls: (question: Question, deciding: boolean) => ReactNode;
    start: (question: Question) => ReactNode;
    decision: (question: Question) => ReactNode;
  };
}) {
  // A call's 16:9 stage is read at arm's length. Keep the same ranked prefix
  // and every survey; spend fewer Q&A slots instead of clipping question text.
  const ranked: ProjectorRow[] = presenter?.rows ?? projectorQuestions(questions, projectorSlots(compact, surveys.length > 0), timer?.questionId)
    .map(question => ({ id: question.id, question }));
  const expired = useTimerSeconds(timer, "expiry") === 0;

  let rank = 0;
  const ended = room.status === "closed";
  const note = room.status === "open" ? [
    room.moderated && "Questions are reviewed before they appear",
    room.voteLimit != null && votesEach(room.voteLimit),
  ].filter(Boolean).join(" · ") : "";

  return (
    <Screen projector compact={compact}>
      {presenter?.bar}
      <Projector ended={ended} present={Boolean(presenter)}>
        <ProjectorMain>
          {/* Letterhead, above the name, in every state (owner decision,
              `2026-09-20`). It used to ride the two `RoomBrand` slots below,
              which render only on an empty or a closed wall — so a paying
              customer's logo was absent from the wall for the whole of a talk
              that had questions on it, which is the only time the wall is
              looked at. Those slots keep our own acquisition line, and now
              render nothing once a room is branded. */}
          {room.branded && <RoomLogo wall logoKey={room.logoKey} />}
          <ProjectorTitle tabIndex={presenter ? -1 : undefined}>{room.name}</ProjectorTitle>
          {/* Closed says so first, in the main column (owner, `2026-11-07`).
              "The questions stay readable" only where the public snapshot has some;
              with none, the line the closed wall already said, because this
              feed is filtered and cannot say whether any were asked
              (`tests/support/claims.ts`). */}
          {ended && <ProjectorEnded>{questions.length > 0
            ? "The questions stay readable at the address under the code."
            : "The queue is empty."}</ProjectorEnded>}
          {surveys.map(survey => <Survey key={survey.id} id={survey.id} question={survey.question} status={survey.status}
            {...publicSurveyDisplay(survey)} large>
            {/* A live choice/rating on the wall never displays totals. Without a line
                saying so, a revealed live survey is a question with bare choices
                and no explanation, and the host reads the projector as broken.
                Word clouds show approved aggregates live only while results are
                public; a private cloud keeps this question and contribution prompt. */}
            {survey.status === "live" && <span>{compact ? `${survey.kind === "word_cloud" ? "Add your response" : "Answer"} in the AskOne side panel or on your phone.${survey.kind !== "word_cloud" && survey.disclosure.state !== "private" ? " The results go up when the survey closes." : ""}` : survey.kind === "word_cloud" ? "Add your response on your phone."
              : survey.disclosure.state !== "private"
              ? "Answer on your phone. The results go up when the survey closes."
              : "Answer on your phone"}</span>}
          </Survey>)}
          {room.status !== "prepared" && (ranked.length === 0 ? (
            /* A `ProjectorNote`, not a list of one: a sentence saying there is
               nothing in the queue must not arrive numbered `01` with `0`
               votes. The words differ because a closed room admits nobody, so
               inviting a scan puts an instruction nobody can follow on a wall
               behind a speaker.

               Both states lead with the sentence the audience page leads with,
               and for the same reason: this wall is fed by an identity-free
               snapshot, so a moderated room's waiting questions are withheld from it exactly
               as they are from a stranger's phone. The open state used to read
               "No questions yet — scan the code and ask the first one",
               which is two claims the wall cannot make: that nothing has been
               asked, and that the next one would be the first. Both are false
               in any moderated room holding a queue a moderator has not reached
               — the most ordinary state a moderated room is ever in. A
               surface may promise primacy only if its feed is unfiltered; the
               moderator's console can, and this one cannot. (Round 12's
               finding, one surface over — `AGENTS.md § 1.6`.) */
            ended
              ? null
              /* L2 (owner, `2026-10-01`): the empty open wall says, at the
                 size the back row reads, that this is where questions land —
                 so a host sees the wall will change and the room knows where
                 to look. "Will appear" claims nothing about what was asked,
                 which this filtered feed cannot know. */
              : <ProjectorEmpty title={WALL_EMPTY_TITLE} cue={compact ? undefined : "Scan the code →"}>
                {compact
                  ? "Ask in the AskOne side panel, or scan the code with your phone. Vote for the ones you want answered, and the top questions rise."
                  : "Scan the code to ask from your phone. No account, no app. Vote for the ones you want answered, and the top questions rise."}
              </ProjectorEmpty>
          ) : (
            <QuestionAgeClock><ProjectorList>
              {ranked.map(({ id, question: q, minHeight }) => {
                if (!q) return <ProjectorQuestionSpace key={id} minHeight={minHeight} />;
                const answered = q.status === "answered";
                const ageAt = answered ? q.answeredAt : q.createdAt;
                const timed = !answered && timer?.questionId === q.id;
                const deciding = timed && expired;
                if (!answered) rank += 1;
                return (
                  <ProjectorQuestion
                    key={q.id}
                    id={presenter ? q.id : undefined}
                    minHeight={minHeight}
                    rank={answered ? <Icon glyph={Check} size={26} /> : pad(rank)}
                    text={q.text}
                    by={deciding ? undefined : q.byName ?? undefined}
                    age={!deciding && ageAt ? <QuestionAge at={ageAt} kind={answered ? "answered" : "asked"} /> : undefined}
                    start={!answered && !timer && presenter?.start(q)}
                    running={Boolean(presenter && timed && !expired)}
                    timer={timed ? <TimerMarker timer={timer} wall>{deciding && presenter?.decision(q)}</TimerMarker> : undefined}
                    pinLabel={questionPinLabel(q, upNextId, room.status === "open")}
                    votes={q.votes}
                    answer={q.answer}
                    answered={answered}
                    present={Boolean(presenter)}
                    controls={presenter?.controls(q, deciding)}
                  />
                );
              })}
            </ProjectorList></QuestionAgeClock>
          ))}
          {/* The offer and, in a moderated room, why a question is not on the
              wall the moment it is asked. Footer, not under the name (L2). */}
          {(!room.branded || note) && <ProjectorBase note={note}>
            <RoomBrand wall branded={room.branded} />
          </ProjectorBase>}
        </ProjectorMain>

        <ProjectorSide>
          {/* A closed wall keeps this block, because closing stops participation
              and not the link (`§ 2.8`): the questions are still there to read.
              Its caption reads "Read the Q&A", the words the closed console
              uses for the same link, and since call 2 (owner, `2026-11-07`)
              its code is unlit and its QR gone: a lit code beside a full QR is
              a join offer, and a closed room admits nobody. The address under
              it still leads to the Q&A. `prepared` keeps "Join code": it admits
              nobody *yet*, scanning it gives "This room hasn't opened yet" and
              its start time, and a code you save now to use later is exactly a
              join code. */}
          <Marquee code={room.code} big={!compact} ended={ended} label={<Label>{ended ? "Read the Q&A" : "Join code"}</Label>} />
          {!ended && <Qr code={code} large={!compact} />}
          {!compact && <><Meter label="Active (5m)" value={room.here} />
          <Meter label="Questions" value={room.questionCount} /></>}
          <ProjectorFoot>
            {room.status === "prepared"
              ? "This room hasn't opened yet"
              : <ProjectorUrl>{code.url.replace(/^https?:\/\//, "")}</ProjectorUrl>}
          </ProjectorFoot>
        </ProjectorSide>
        {presenter?.toast}
      </Projector>
    </Screen>
  );
}

/** The open wall's empty state, shared with the tests that read it. */
export const WALL_EMPTY_TITLE = "Questions will appear here.";

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
