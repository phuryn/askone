import type { Metadata } from "next";
import Link from "next/link";
import { DocsGuide, DocsSection } from "@/components/DocsGuide";
import { GuideStep, GuideSteps, ReadingCallout } from "@/components/kit/Reading";
import { GuideShot } from "@/components/guide/GuideShot";
import { docsEntry } from "@/lib/docs";
import { MAX_DISPLAY_NAME, MAX_QUESTION } from "@/lib/limits";
import { NAME_MODERATION_REFUSAL } from "@/lib/moderation-copy";
import { FREE, PREMIUM } from "@/lib/plan";
import { CODE_ALPHABET } from "@/lib/room-code";
import { siteHost } from "@/lib/site-url";

/* The host a reader types or sees: `askone.org` in production, the hosted
   development site's own on that site (`2026-12-04`). */
const HOST = siteHost();

const GUIDE = docsEntry("/docs/invite-participants");
const sections = {
  share: { id: "share", title: "The link, the code and the QR code" },
  projector: { id: "projector", title: "The projector view" },
  joining: { id: "joining", title: "What joining looks like" },
  displayNames: { id: "display-names", title: "Display names" },
  capacity: { id: "capacity", title: "How many people can join" },
  integrations: { id: "integrations", title: "Zoom, Google Meet, Google Slides and ChatGPT" },
} as const;

export const metadata: Metadata = {
  title: GUIDE.title,
  alternates: { canonical: GUIDE.href },
  description: GUIDE.summary,
};

/** The characters a join code never uses, derived from the alphabet that
 *  draws codes, so the sentence cannot outlive a change to it. */
const UNUSED = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"].filter(character => !CODE_ALPHABET.includes(character));
const unusedList = `${UNUSED.slice(0, -1).join(", ")} or ${UNUSED.at(-1)}`;

/** Quoted controls and messages are strings in `HostRoom.tsx`, `JoinQr.tsx`,
 *  `CopyLink.tsx`, `room-actions.ts`, `RoomPage.tsx`, `actions.ts` and
 *  `EmbedSession.tsx`, pinned by `tests/unit/docs-invite-participants.test.ts`. */
export default function InviteParticipantsPage() {
  return (
    <DocsGuide
      entry={GUIDE} updated="28 December 2026"
      details={{
        facts: {
          who: "Room host or moderator",
          plan: `${FREE.planName} or ${PREMIUM.planName}`,
          audience: "A browser with cookies enabled to participate. No account needed.",
        },
        contents: Object.values(sections),
        product: { href: "/live-qa", title: "Live Q&A" },
      }}
      intro={<>
        <p>
          Your audience needs a phone or laptop with a browser: no account, no app, nothing to
          install. They join with the room&rsquo;s link, its six-character code or its QR code.
        </p>
      </>}
    >
      <GuideSteps>
        <GuideStep {...sections.share} shot={<GuideShot scene="join" />}>
          <p>
            Every room&rsquo;s link is <strong>{HOST}/r/</strong> followed by its join code. Both are
            at the top of the room&rsquo;s console, under <strong>Join code</strong>.
          </p>
          <ul>
            <li>
              <strong>Copy link</strong>, the copy icon, puts the link on your clipboard for a chat, an
              email or a calendar invitation.
            </li>
            <li>
              <strong>Show QR</strong> shows a QR code for the link, and <strong>Download PNG</strong>{" "}
              saves it for a slide.
            </li>
            <li>
              <strong>Open as a participant</strong> opens the room in a new tab exactly as your audience
              gets it.
            </li>
          </ul>
          <p>
            To type the code instead of scanning, people go to <Link href="/join">{HOST}/join</Link> and enter the six
            characters. Upper or lower case both work, and codes never use {unusedList}, so there is
            nothing to mistake for something else.
          </p>
          <ReadingCallout kind="Tip">
            <p>
              You can send the link before the session. With automatic opening on, the page shows
              when asking opens in each participant&rsquo;s time zone. Before a manual opening it says
              &ldquo;This room hasn&rsquo;t opened yet&rdquo;. The page switches to the room once it opens.
            </p>
          </ReadingCallout>
        </GuideStep>

        <GuideStep {...sections.projector} shot={<GuideShot scene="join-wall" />}>
          <p>
            Select <strong>Open projector</strong> on the room&rsquo;s console to open the wall in a new
            tab. Put it on the screen behind you or share it in your call. Both walls are always dark.
            While the room is open, they show the join code, QR code, top questions and live surveys
            for this session. A wall left open refreshes at the next automatic opening.
          </p>
          <p>
            Moderators and admins open the presenter&rsquo;s wall, where they can handle questions as
            they talk and start a timer on a question. Both walls show the countdown, the tally
            when time runs out and the vote limit if you set one. Use <strong>Copy the public wall link</strong> to send the same view to a venue
            computer. The public wall needs no sign-in, has no controls and updates by itself. Neither
            wall shows questions waiting for review.
          </p>
        </GuideStep>

        <GuideStep {...sections.joining} shot={<GuideShot scene="phone" />}>
          <ol>
            <li>Someone opens the link or scans the code, and the room opens in their browser.</li>
            <li>
              They type a question of up to {MAX_QUESTION} characters and select <strong>Ask</strong>.
              If it has to wait for review, it shows as <strong>Waiting for the host</strong>: they can
              see their own waiting question, and nobody else can until it is approved.
            </li>
            <li>
              They upvote the questions they want answered, and can take a vote back. <strong>Top</strong>{" "}
              shows the topic marked Now first, then their own questions waiting for review,
              then pins, then the rest by votes.{" "}
              <strong>Recent</strong> lists them by time. <strong>Answered</strong>{" "}
              collects the ones you have marked answered this session. <strong>Earlier</strong>{" "}
              shows approved and answered questions from previous sessions. It&rsquo;s there to read.
            </li>
            <li>
              If you set a vote limit, people see how many votes they have left. Asking costs no vote.
              They can vote for their own question or tap a vote again to take it back. Answering or
              hiding a question returns its votes. Carried questions keep their votes in the next session.
              With no limit, the asker automatically votes for their question.
            </li>
            <li>
              On their phones, people see the minutes left beside the topic marked Now in <strong>Live</strong>.
              When time runs out, they vote there to keep going or move on. They see the tally
              after voting and can change their vote until you decide.
              This vote is separate from their votes on topics.
            </li>
            <li>
              They answer any live survey shown above the questions. A word-cloud answer is screened
              before it is saved, and an answer cannot be changed once it is saved.
            </li>
          </ol>
          <ReadingCallout kind="Note">
            <p>
              An open room needs one cookie, which holds a random number and nothing else: it keeps a
              person&rsquo;s questions theirs and counts their vote once. With cookies switched off, the
              room asks them to &ldquo;Turn cookies on to join this room.&rdquo; Reading a closed room needs
              no cookie.
            </p>
          </ReadingCallout>
        </GuideStep>

        <GuideStep {...sections.displayNames} shot={<GuideShot scene="display-name" />}>
          <p>
            People ask as a guest unless they add a name. They select <strong>Guest &middot; add a
            name</strong> under the question box, type up to {MAX_DISPLAY_NAME} characters and select{" "}
            <strong>Save</strong>. The name is shown on their questions; leaving it empty keeps them a
            guest.
          </p>
          <p>
            Every name is screened before anyone sees it, in every room, whatever its moderation. A name
            that is not accepted gets &ldquo;{NAME_MODERATION_REFUSAL}&rdquo; A clearly offensive one
            also stops that person adding a name in your organization&rsquo;s rooms for 24 hours; they
            can still ask, vote and answer surveys. More in <Link href="/docs/moderation">Moderation</Link>.
          </p>
        </GuideStep>

      </GuideSteps>

      <DocsSection {...sections.capacity}>
        <ul>
          <li>
            <strong>{FREE.planName}</strong>: up to {FREE.participantCap.toLocaleString("en-US")}{" "}
            participants in each room.
          </li>
          <li>
            <strong>{PREMIUM.planName}</strong>: up to {PREMIUM.participantCap.toLocaleString("en-US")}{" "}
            participants in each room.
          </li>
        </ul>
        <p>
          You count once per room in each session, when you first ask, vote, set a name or answer a
          survey. Reading the room does not count. Once a session is full, anyone trying to join sees
          &ldquo;This room is full &mdash; it has reached the number of people the plan
          allows.&rdquo; People already counted in this session can carry on. The console&rsquo;s{" "}
          <strong>Joined</strong> figure starts over for each session, even if the room stayed open.
          The new session uses the organization&rsquo;s current plan. Returning participants need
          a place again.
        </p>
      </DocsSection>

      <DocsSection {...sections.integrations}>
        <ul>
          <li>
            <strong>Zoom</strong>: the AskOne app puts the wall on the meeting&rsquo;s shared screen,
            and everyone asks from the Apps panel. To use a room you opened here, type its code into{" "}
            <strong>Room code or link</strong>. See <Link href="/docs/zoom">AskOne for Zoom</Link>.
          </li>
          <li>
            <strong>Google Meet</strong>: if you use the AskOne add-on, type the room&rsquo;s code or
            link into{" "}
            <strong>Room code or link</strong>, select <strong>Open room</strong>, then{" "}
            <strong>Start activity for everyone</strong> to share the room with the call. See{" "}
            <Link href="/docs/meet">AskOne for Google Meet</Link>.
          </li>
          <li>
            <strong>Google Slides</strong>: start Q&amp;A from the AskOne sidebar and insert a join
            slide with the room&rsquo;s link and QR code. See{" "}
            <Link href="/docs/slides">AskOne for Google Slides</Link>.
          </li>
          <li>
            <strong>ChatGPT</strong>: create a room or a poll from a conversation. See{" "}
            <Link href="/docs/chatgpt">AskOne for ChatGPT</Link>.
          </li>
        </ul>
        <p>In every case, people can also join with the link or the code on their own phones.</p>
      </DocsSection>
    </DocsGuide>
  );
}
