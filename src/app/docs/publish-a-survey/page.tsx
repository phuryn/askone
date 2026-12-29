import type { Metadata } from "next";
import Link from "next/link";
import { DocsGuide, DocsSection } from "@/components/DocsGuide";
import { GuideStep, GuideSteps, ReadingCallout } from "@/components/kit/Reading";
import { GuideShot } from "@/components/guide/GuideShot";
import { docsEntry } from "@/lib/docs";
import { FREE, PREMIUM } from "@/lib/plan";
import {
  MAX_SURVEY_OPTION, MAX_SURVEY_OPTIONS, MAX_SURVEY_QUESTION, MAX_SURVEY_TEXT, MAX_SURVEYS_PER_SESSION,
  MIN_SURVEY_OPTIONS,
} from "@/lib/limits";
import { SURVEY_SCREENS } from "@/lib/surveys";

const GUIDE = docsEntry("/docs/publish-a-survey");
const sections = {
  kinds: { id: "kinds", title: "The kinds" },
  draft: { id: "draft", title: "Draft a survey" },
  launch: { id: "launch", title: "Launch the survey" },
  participants: { id: "participants", title: "What participants see" },
  close: { id: "close", title: "Close a survey" },
  screens: { id: "screens", title: "Take a survey off the screens" },
} as const;

export const metadata: Metadata = {
  title: GUIDE.title,
  alternates: { canonical: GUIDE.href },
  description: GUIDE.summary,
};

/** Controls quoted here are strings in `SurveyEditor.tsx`, `SurveysPanel.tsx`,
 *  `ClosedSurveyScreens.tsx` and `AudienceSurvey.tsx`, pinned by
 *  `tests/unit/docs-publish-a-survey.test.ts`. "Participants see results" is
 *  ticked for every new survey (`newSurveyInput` in `validation.ts`); the test
 *  holds this page to that default. */
export default function PublishASurveyPage() {
  return (
    <DocsGuide
      entry={GUIDE} updated="29 December 2026"
      details={{
        facts: {
          who: "Organization administrator or moderator",
          plan: `${FREE.planName} or ${PREMIUM.planName}`,
          audience: "A browser with cookies enabled to participate. No account needed.",
        },
        contents: Object.values(sections),
        product: { href: "/polls", title: "Polls, quizzes and word clouds" },
      }}
      intro={<>
        <p>
          A survey asks the whole room something alongside the Q&amp;A. It appears on the projector
          and above the current session&rsquo;s questions on phones. Administrators and moderators
          run surveys from the{" "}
          <strong>Surveys</strong> panel on a room&rsquo;s console.
        </p>
      </>}
    >
      <DocsSection {...sections.kinds}>
        <ul>
          <li>
            <strong>Choice</strong>: a poll with {MIN_SURVEY_OPTIONS} to {MAX_SURVEY_OPTIONS} options of
            up to {MAX_SURVEY_OPTION} characters each. <strong>Single choice</strong> takes one answer;{" "}
            <strong>Multiple choice</strong> takes any number, so its percentages, which are of
            respondents, can add up to more than 100%.
          </li>
          <li>
            <strong>Quiz</strong>: a single-choice question with one option marked as correct. The
            correct answer is shown after the quiz closes, only while its results are shared. There are
            no individual scores or leaderboards.
          </li>
          <li>
            <strong>Rating</strong>: a scale of <strong>1&ndash;5</strong> or <strong>1&ndash;10</strong>,
            with optional labels for the low and the high end. Results show how many people chose each
            point, and the average.
          </li>
          <li>
            <strong>Word cloud</strong>: each participant sends one response of 1 to {MAX_SURVEY_TEXT}{" "}
            characters. The same response from several people, in any letter case, grows larger in the
            cloud.
          </li>
        </ul>
        <p>
          A survey question can be up to {MAX_SURVEY_QUESTION} characters, and each session can have up to{" "}
          {MAX_SURVEYS_PER_SESSION} surveys. Drafts count toward the limit. Surveys launched in earlier sessions do not.
        </p>
      </DocsSection>

      <GuideSteps>
        <GuideStep {...sections.draft} shot={<GuideShot scene="survey-editor" />}>
          <ol>
            <li>
              Select <strong>New survey</strong> and choose the kind under <strong>Survey type</strong>:{" "}
              <strong>Choice</strong>, <strong>Rating</strong>, <strong>Quiz</strong> or{" "}
              <strong>Word cloud</strong>. Each starts with an example to overwrite.
            </li>
            <li>
              Write the <strong>Survey question</strong>, then the options or the scale.{" "}
              <strong>Add option</strong> adds a choice.
            </li>
            <li>
              <strong>Participants see results</strong> is ticked for every new survey, which shares the
              results with the room. Untick it to keep the results to yourself; you can change it later.
            </li>
            <li>
              Select <strong>Create survey</strong>. The survey is saved as a draft: nobody sees it yet,
              and you can still <strong>Edit</strong> it, or remove it with <strong>Delete
              survey</strong> in its <strong>&hellip;</strong> menu.
            </li>
          </ol>
        </GuideStep>

        <GuideStep {...sections.launch} shot={<GuideShot scene="survey-draft" />}>
          <p>
            Select <strong>Launch</strong> when you want the room to answer. Launching needs an open
            room, so you can prepare drafts in an upcoming room and launch them during the session.
            Once launched, the question and its choices can no longer be changed.
          </p>
          <p>
            Several surveys can be live at once. They appear in launch order on the projector and
            on phones above Live and Answered. If you&rsquo;re reading Earlier, switch back to see them.
          </p>
        </GuideStep>

        <GuideStep {...sections.participants} shot={<GuideShot scene="survey-answer" />}>
          <ul>
            <li>
              <strong>Before answering</strong>: the question with its choices, or a box for a word cloud
              response, and <strong>Answer</strong>. An answer is final once it is saved.
            </li>
            <li>
              <strong>After answering, with results shared</strong>: the results so far. While a poll,
              quiz or rating is live, only people who have answered it see them, and the projector
              shows them when you close it, unless another survey is still live (below). For a blind
              poll, keep results private until you close it: shared live totals reach the browser
              before the person answers, even though the screen shows them only after.
            </li>
            <li>
              <strong>After answering, with results not shared</strong>: their own answer, and a note
              that the results are hidden unless you share them.
            </li>
            <li>
              <strong>Word clouds</strong> screen each new response before saving it. A participant can
              edit a refused response and try again. With results shared, everyone sees accepted responses
              in the cloud, including on the projector. Unticking{" "}
              <strong>Participants see results</strong> takes the words off the phones and the projector
              while people can still respond. You can also hide any single response with{" "}
              <strong>Hide</strong>, in the list of <strong>Responses</strong> under the survey.
            </li>
          </ul>
        </GuideStep>

        <GuideStep {...sections.close} shot={<GuideShot scene="survey-live" />}>
          <p>
            Select <strong>Close survey</strong> to stop taking answers. Closing the room closes every
            live survey at the same moment. Once a survey with shared results closes, and no other
            survey is still live, everyone sees its results, on the phones and the projector, and a quiz
            shows its correct answer. While another survey is live, the screens show that one instead,
            and when it closes they show only the surveys closed at that moment: one you closed earlier
            does not come back. Each <strong>Close survey</strong> is its own moment, so closing several
            live surveys one by one shows only the last one&rsquo;s results. To reveal several together,
            leave them live and close the room, which closes them all at once.
          </p>
          <ReadingCallout kind="Note">
            <p>
              A closed survey cannot be reopened. To ask it again while the room is open, choose{" "}
              <strong>Duplicate as a draft in this room</strong> from its <strong>&hellip;</strong> menu.
            </p>
          </ReadingCallout>
        </GuideStep>

        <GuideStep {...sections.screens} shot={<GuideShot scene="survey-closed" />}>
          <p>
            While no survey is live, the phones and the projector keep showing the survey you closed
            last in this session, or every survey that closed with the room. Launching another survey
            takes its place. The next session starts without survey cards.
          </p>
          <p>
            To take a closed survey down sooner, select <strong>Remove from screens</strong> on its card
            under Surveys, or in the room&rsquo;s Report once the room has closed. It leaves
            every phone and the projector. The results stay on your console, in the exports and
            in that session&rsquo;s Report when it closes. <strong>Show again</strong> puts it back. A survey a newer one
            has replaced says &ldquo;{SURVEY_SCREENS.superseded}&rdquo; and cannot return to the
            screens.
          </p>
          <p>
            Where the results appear, and how to export them, is in{" "}
            <Link href="/docs/survey-results">View survey results</Link>.
          </p>
        </GuideStep>
      </GuideSteps>
    </DocsGuide>
  );
}
