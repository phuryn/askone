import type { Metadata } from "next";
import Link from "next/link";
import { DocsGuide, DocsSection } from "@/components/DocsGuide";
import { GuideStep, GuideSteps, ReadingCallout } from "@/components/kit/Reading";
import { GuideShot } from "@/components/guide/GuideShot";
import { docsEntry } from "@/lib/docs";
import { FREE, PREMIUM } from "@/lib/plan";

const GUIDE = docsEntry("/docs/survey-results");
const sections = {
  console: { id: "console", title: "In the console, while the session runs" },
  phonesAndProjector: { id: "phones-and-projector", title: "On the phones and the projector" },
  report: { id: "report", title: "The Report, after closing" },
  exports: { id: "exports", title: "Exports" },
} as const;

export const metadata: Metadata = {
  title: GUIDE.title,
  alternates: { canonical: GUIDE.href },
  description: GUIDE.summary,
};

/** The Report's sections and the export actions are labels in `RoomReport.tsx`
 *  and `room-actions.ts`, pinned by `tests/unit/docs-survey-results.test.ts`.
 *  Exports are `room:manage`, the Report `room:read` (`docs/permissions.md`). */
export default function SurveyResultsPage() {
  return (
    <DocsGuide
      entry={GUIDE} updated="26 December 2026"
      details={{
        facts: {
          who: "Administrators and moderators read results. Administrators export.",
          plan: `${FREE.planName} or ${PREMIUM.planName}`,
          audience: "A browser with cookies enabled to participate. No account needed.",
        },
        contents: Object.values(sections),
        product: { href: "/polls", title: "Polls, quizzes and word clouds" },
      }}
      intro={<>
        <p>
          Survey results reach three places: your console, the audience&rsquo;s phones and the
          projector. Once a room closes, its Report adds them up beside the room&rsquo;s questions and
          participation. Administrators can also export them as CSV at any time.
        </p>
      </>}
    >
      <GuideSteps>
        <GuideStep {...sections.console} shot={<GuideShot scene="survey-live" />}>
          <p>
            Administrators and moderators see every launched survey&rsquo;s results as they come in, in
            the <strong>Surveys</strong> panel, whether or not they are shared with the room. A poll or
            quiz shows the votes and percentage for each option, a rating also shows its average, and a
            word cloud shows its words with a list of <strong>Responses</strong>, each of which you can{" "}
            <strong>Hide</strong>. Multiple-choice percentages are of respondents, so they can add up to
            more than 100%.
          </p>
          <p>
            To check what the room is being shown, switch the Questions panel to{" "}
            <strong>Audience view</strong>, which shows the surveys the way participants see them, or
            select <strong>Open as a participant</strong>.
          </p>
        </GuideStep>

        <GuideStep {...sections.phonesAndProjector} shot={<GuideShot scene="survey-wall" />}>
          <p>When <strong>Participants see results</strong> is ticked:</p>
          <ul>
            <li>
              while a poll, quiz or rating is live, each participant sees the results after answering
              it, and the projector waits;
            </li>
            <li>
              when it closes, and no other survey is still live, the results go up for everyone,
              projector included, and a quiz shows its correct answer and how many people chose it;
            </li>
            <li>a word cloud is visible to everyone, projector included, from its first saved response.</li>
          </ul>
          <p>
            Unticked, the results stay in your console. Shared results leave the screens when a new
            session starts, another survey takes their place or you choose <strong>Remove from screens</strong>. See{" "}
            <Link href="/docs/publish-a-survey">Publish a survey</Link>.
          </p>
        </GuideStep>

        <GuideStep {...sections.report} shot={<GuideShot scene="survey-report" />}>
          <p>
            When a room closes, its console shows a <strong>Report</strong>, which administrators and
            moderators can read for the session that ended:
          </p>
          <ul>
            <li>
              <strong>Participants</strong> and <strong>Engagement</strong>: how many people took part,
              and how many of them asked a question, cast a vote they still hold or answered a
              survey during this session.
            </li>
            <li>
              <strong>Questions</strong>: how many were approved, answered, still waiting, and hidden.
            </li>
            <li>
              <strong>Participation</strong>: upvotes, askers and voters. A carried vote adds to
              upvotes. Only votes cast this session and still in place count toward voters or engagement.
            </li>
            <li>
              <strong>Survey results</strong> for surveys launched this session, including those whose results were never
              shared.
            </li>
          </ul>
          <ReadingCallout kind="Note">
            <p>
              Moderation after closing can change the figures.
              Someone who only read the room is not counted. Reopening the room replaces the Report with
              the live figures until it closes again.
            </p>
          </ReadingCallout>
        </GuideStep>

        <GuideStep {...sections.exports} shot={<GuideShot scene="export" />}>
          <p>
            Administrators can download a room&rsquo;s data as CSV from the … (<strong>More actions</strong>) menu
            on its console. Both exports cover the whole room and have a <strong>Session</strong>{" "}
            column with the start time in the room&rsquo;s time zone. Unlaunched drafts have an empty session cell.
          </p>
          <ul>
            <li>
              <strong>Export Q&amp;A</strong>: every question that is not hidden, with the host&rsquo;s
              comment and when it was saved, the asker&rsquo;s display name, its status, votes, whether it
              was pinned and when it was asked. Available once the room has opened.
            </li>
            <li>
              <strong>Export surveys</strong>: every survey&rsquo;s totals, including results that were
              never shared and each quiz&rsquo;s correct answer. It never contains individual answers
              or who gave them; a word cloud lists each visible response with its count.
            </li>
            <li>
              <strong>Copy answers link</strong>, on a closed room: copies the public link to its
              current Answered tab. The link follows the room into the next session and shows
              later changes. Anyone with the link can read it.
            </li>
          </ul>
          <ReadingCallout kind="Note">
            <p>
              Moderators cannot export. An agent can read survey results too, with an administrator&rsquo;s
              API token; see <Link href="/docs/mcp">{docsEntry("/docs/mcp").title}</Link>.
            </p>
          </ReadingCallout>
        </GuideStep>
      </GuideSteps>
    </DocsGuide>
  );
}
