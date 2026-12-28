import type { Metadata } from "next";
import { Fragment } from "react";
import Link from "next/link";
import { DocsGuide, DocsSection } from "@/components/DocsGuide";
import { GuideStep, GuideSteps, ReadingCallout } from "@/components/kit/Reading";
import { GuideShot } from "@/components/guide/GuideShot";
import { docsEntry } from "@/lib/docs";
import { FREE, PREMIUM } from "@/lib/plan";
import { MAX_QUESTION_ANSWER } from "@/lib/limits";
import { MODERATION_CHOICES, NAME_MODERATION_REFUSAL, NAME_MODERATION_SANCTION } from "@/lib/moderation-copy";
import { QUESTION_CONTROLS } from "@/lib/question-controls";
import { QUESTION_PIN_LABELS } from "@/lib/question-order";

const GUIDE = docsEntry("/docs/moderation");
const sections = {
  choices: { id: "choices", title: "The three choices" },
  change: { id: "change", title: "Changing it during a session" },
  queue: { id: "queue", title: "Working the queue" },
  rejected: { id: "rejected", title: "Questions the AI rejected" },
  ban: { id: "ban", title: "Banning a participant" },
  invite: { id: "invite", title: "Inviting moderators" },
  displayNames: { id: "display-names", title: "Display names" },
} as const;

export const metadata: Metadata = {
  title: GUIDE.title,
  alternates: { canonical: GUIDE.href },
  description: GUIDE.summary,
};

/** The three choices, their sentences and "What the AI checks" are rendered
 *  from `moderation-copy.ts`, the module the New room form and the console
 *  render, so this page cannot describe the AI differently from the product
 *  (`AGENTS.md § 2.6`: it never judges topicality, and nothing here may say
 *  it does). Controls are pinned by `tests/unit/docs-moderation.test.ts`; the
 *  moderator's can/cannot lists follow `AGENTS.md § 2.6` and
 *  `docs/permissions.md`. */
export default function ModerationPage() {
  return (
    <DocsGuide
      entry={GUIDE} updated="28 December 2026"
      details={{
        facts: {
          who: "Administrators choose the mode. Administrators and moderators review questions.",
          plan: `${FREE.planName} or ${PREMIUM.planName}`,
          audience: "A browser with cookies enabled to participate. No account needed.",
        },
        contents: Object.values(sections),
        product: { href: "/ai-moderation", title: "AI moderation" },
      }}
      intro={<>
        <p>
          Every organization room has one of three moderation settings, chosen when the room is created and
          changeable at any time. A room started from Zoom, Google Meet, Google Slides or ChatGPT without
          an AskOne account always uses AI until you keep it in your organization. Whichever it is, administrators and moderators can act on any
          question. Display names and new word-cloud responses are screened in every room.
        </p>
      </>}
    >
      <DocsSection {...sections.choices}>
        {MODERATION_CHOICES.map(choice => <Fragment key={choice.mode}>
          <h3>{choice.title}{"badge" in choice ? ` (${choice.badge.toLowerCase()})` : ""}</h3>
          <p>{choice.hint}</p>
          {"more" in choice && <>
            <p><strong>{choice.more.title}</strong></p>
            {choice.more.body.map(line => <p key={line}>{line}</p>)}
          </>}
        </Fragment>)}
        <p>
          <strong>AI moderation</strong> is the default for a new room, and it is included on every
          plan, within fair use. On the AI setting, the question text and the room&rsquo;s name
          and description go to the model; no participant name, cookie or IP address goes with that
          question. If the organization&rsquo;s AI allowance for the day runs out, or the AI cannot be
          reached, new questions wait for a person instead: the console says &ldquo;AI moderation is
          paused for today. New questions wait for you.&rdquo; when the allowance is the reason.
        </p>
        <p>
          When the AI hides a question, the person who asked it sees &ldquo;Not accepted in this
          room.&rdquo; beside it; nobody else in the room sees it.
        </p>
      </DocsSection>

      <GuideSteps>
        <GuideStep {...sections.change} shot={<GuideShot scene="moderation-settings" />}>
          <p>
            An administrator can change a room&rsquo;s moderation before, during or after the session.
            Open <strong>Room settings</strong> at the bottom of the room&rsquo;s console (on a phone,
            select <strong>Settings</strong> first) and choose another option under{" "}
            <strong>Moderation</strong>. AskOne asks you to confirm, and tells you
            what happens to the questions already there:
          </p>
          <ul>
            <li>
              <strong>To No moderation</strong>: every question waiting for review in this session becomes visible to
              everyone at once, including on the projector. The confirmation says how many first. New
              questions then appear immediately. Questions left waiting in Earlier stay there.
            </li>
            <li>
              <strong>To Human moderation</strong>: new questions wait for you. Questions already
              approved, answered, waiting or rejected keep their state.
            </li>
            <li>
              <strong>To AI moderation</strong>: the AI reviews new questions and the waiting questions
              named in the confirmation. Questions sent back by a moderator or already reviewed by AI
              keep their state. Leave a console on a current session view, even in a background tab.
              If you switch to Earlier or close the console, return to a current view to resume.
              A new session ends the review. Anything the AI cannot review waits for you.
            </li>
          </ul>
          <ReadingCallout kind="Note">
            <p>Moderators see the room&rsquo;s setting but cannot change it.</p>
          </ReadingCallout>
        </GuideStep>

        <GuideStep {...sections.queue} shot={<GuideShot scene="moderator-queue" />}>
          <p>
            The <strong>Questions</strong> panel on the room&rsquo;s console has three views for this session:{" "}
            <strong>Moderate</strong>, with waiting and approved questions and their controls;{" "}
            <strong>Audience view</strong>, which shows the questions as the room sees them, in the
            room&rsquo;s order; and <strong>Answered</strong>. Earlier appears when there are questions
            from past sessions to read. If you already have questions on screen, new ones wait behind
            a <strong>new questions</strong> button at the bottom. A question marked Now appears in
            the list as soon as you finish what you&rsquo;re doing, without a tap.
          </p>
          <ul>
            <li>
              <strong>Approve</strong> or <strong>Reject</strong> a waiting question. An approved
              question reaches the phones and the projector. A question you reject is hidden from the room.
              The row stays in place. You have eight seconds to choose <strong>Undo</strong>,
              or until the next session starts if that comes first.
            </li>
            <li>
              Use <strong>{QUESTION_CONTROLS.pin}</strong> on an approved question to give it priority.
              The question marked Now stays first in Top. The first other pin reads <strong>{QUESTION_PIN_LABELS.top}</strong> in an open room. Other pins,
              including all pins in the session that just closed, read <strong>{QUESTION_PIN_LABELS.pinned}</strong>.
              Use <strong>{QUESTION_CONTROLS.unpin}</strong> to clear the pin.
            </li>
            <li>
              <strong>Mark answered</strong> moves a question to the Answered view, for everyone;{" "}
              <strong>Mark unanswered</strong> moves it back.
            </li>
            <li>
              In the current session, <strong>Comment</strong> adds one note of up to {MAX_QUESTION_ANSWER.toLocaleString("en-US")}{" "}
              characters, shown under the question as <strong>From the host</strong> on the phones and
              the projector. <strong>Save comment</strong> leaves the question&rsquo;s status alone;{" "}
              <strong>Save and mark answered</strong> does both. On a timed question, it also ends
              the timer without offering Undo. <strong>Edit comment</strong> and{" "}
              <strong>Remove comment</strong> change it later. The order stays in place while you write.
              If someone marks the question answered, you can still save. If they hide it, send it back
              or delete it, you can copy your draft.
              In Earlier, you can comment once on a question marked Wants an email answer. A reply
              to a waiting question stays private. Other replies appear beside the question in
              Earlier. Check the text before saving. You can&rsquo;t edit or remove it there.
            </li>
            <li>
              While the room is open, choose <strong>Move to the current session</strong> from a
              question’s … menu in Earlier. It keeps its status, votes, comments and pin.
            </li>
            <li>
              <strong>Send back</strong>, in an approved question&rsquo;s <strong>&hellip;</strong> menu,
              returns it to waiting for review.
            </li>
            <li>
              <strong>Delete question&hellip;</strong>, in the same menu, removes a question for everyone,
              with its votes and comment. It cannot be undone, and it does not ban whoever asked it.
            </li>
          </ul>
          <p>
            To moderate from the wall, choose <strong>Open projector</strong>. Hover over a question or
            Tab to its controls. Use <strong>{QUESTION_CONTROLS.pin}</strong> or <strong>{QUESTION_CONTROLS.unpin}</strong>{" "}
            beside the check for <strong>Mark answered</strong>. Use the return arrow
            for <strong>Mark unanswered</strong>. On an open question, the <strong>&hellip;</strong> menu
            offers <strong>Send back</strong> (in Safari 16 and older, send a question back from the
            console). You have eight seconds to choose <strong>Undo</strong> in the same session.
            Answered questions give up their rank and fill spare spaces below the open ones.
          </p>
          <p>
            When an administrator sets a time per question, the presenter’s wall and Moderate show{" "}
            <strong>Start</strong> with the room’s time on the next question. Use the … menu to start
            another question or choose another length. While the timer runs, the row’s tools offer{" "}
            <strong>+1 min</strong> and <strong>Stop</strong>. Stopping returns the question to its
            usual place. Starting and stopping leave pins alone. Changing the room’s time applies
            to the next timer you start. Choosing <strong>Off</strong> ends the current round.
          </p>
          <p>
            When time runs out, people vote on their phones. The majority choice lights up, and you
            decide even on a tie. <strong>Keep going</strong> adds half the original time rounded up
            and starts a fresh vote at the end. <strong>Move on</strong> marks the question answered.
            Undo brings the question back without the timer. Start the next one when you’re ready.
          </p>
        </GuideStep>

        <GuideStep {...sections.rejected} shot={<GuideShot scene="moderator-rejected" />}>
          <p>
            Below the queue, <strong>Rejected by AI</strong> lists this session&rsquo;s rejections.
            Only moderators and administrators can see it. Use <strong>Approve</strong> to publish
            a question the AI got wrong before the next session starts. Older rejections cannot
            be restored. Check the count before using <strong>Delete all</strong>. It removes
            every question still rejected by AI in this room, including earlier sessions.
          </p>
        </GuideStep>

        <GuideStep {...sections.ban} shot={<GuideShot scene="moderator-ban" />}>
          <p>
            To stop someone taking part, open the <strong>&hellip;</strong> menu on one of their
            questions, choose <strong>Ban participant</strong>, and confirm. For 24 hours they cannot
            take part in any of your organization&rsquo;s rooms: their phone shows that a moderator
            paused their participation, in place of the room&rsquo;s questions and surveys. Their
            existing questions and word cloud responses are hidden at once, and stay hidden after the
            ban ends.
          </p>
          <p>
            A ban applies to the identity the participant took part with: the browser they used &mdash;
            the same anonymous identity that counts their vote once &mdash; or the ChatGPT or AskOne
            account they asked through from an AI assistant. A banned participant is told they
            cannot take part right now, and when they can again.
          </p>
        </GuideStep>

        <GuideStep {...sections.invite} shot={<GuideShot scene="invite-moderator" />}>
          <p>
            A moderator is a member of your organization with the <strong>Moderator</strong> role. An
            administrator invites them:
          </p>
          <ol>
            <li>
              On the <strong>Rooms</strong> page, open the organization switcher at the top and choose{" "}
              <strong>Manage</strong>.
            </li>
            <li>Open <strong>Members</strong> and invite them by email address.</li>
            <li>Choose <strong>Moderator</strong> as their role, and send the invitation.</li>
          </ol>
          <p>
            Once they accept and sign in, they see your organization&rsquo;s rooms. Every plan includes
            moderators.
          </p>

          <h3>What a moderator can do</h3>
          <ul>
            <li>See all of the organization&rsquo;s rooms, and open their consoles and projectors.</li>
            <li>
              Approve, reject, send back, pin and unpin questions, comment on them, and mark them
              answered or unanswered.
            </li>
            <li>Run the timer from the console or the presenter’s wall.</li>
            <li>Ban a participant.</li>
            <li>
              Create, launch and close surveys, choose whether their results are shared, and see their
              results.
            </li>
            <li>Read a closed room&rsquo;s Report.</li>
          </ul>

          <h3>What only an administrator can do</h3>
          <ul>
            <li>Create, open, close, reopen, rename, duplicate or delete rooms, and edit their description.</li>
            <li>Change a room&rsquo;s moderation setting, vote limit or time per question.</li>
            <li>Export a room&rsquo;s questions or survey results.</li>
            <li>Invite members, and manage billing, the organization&rsquo;s logo and API tokens.</li>
          </ul>
          <p>
            Rooms themselves are in <Link href="/docs/open-a-room">Open a room</Link>.
          </p>
        </GuideStep>

      </GuideSteps>

      <DocsSection {...sections.displayNames}>
        <p>
          Every display name is screened by AI before anyone sees it, in every room, whatever its
          moderation setting; only the name is sent. A name that is not accepted is refused with
          &ldquo;{NAME_MODERATION_REFUSAL}&rdquo; A clearly offensive one is also sanctioned with
          &ldquo;{NAME_MODERATION_SANCTION}&rdquo; That block covers all of your organization&rsquo;s
          rooms, and the person can still ask, vote and answer surveys without a name.
        </p>
        <p>
          New word-cloud responses are screened before they are saved, whatever the room&rsquo;s
          question moderation setting. If a response is refused, the participant can change it
          and try again.
        </p>
      </DocsSection>
    </DocsGuide>
  );
}
