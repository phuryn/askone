import type { Metadata } from "next";
import Link from "next/link";
import { DocsGuide, DocsSection } from "@/components/DocsGuide";
import { GuideStep, GuideSteps, ReadingCallout } from "@/components/kit/Reading";
import { GuideShot } from "@/components/guide/GuideShot";
import { OrganizationRetention } from "@/components/OrganizationRetention";
import { ZoomRetention } from "@/components/ZoomRetention";
import { docsEntry } from "@/lib/docs";
import { FREE, PREMIUM } from "@/lib/plan";
import { MAX_PREPARED_ROOMS } from "@/lib/limits";
import { ROOM_RETENTION } from "@/lib/organization-retention";
import { CARRY_OVER_HELP, SCHEDULE_VISITS, automaticOpeningNote } from "@/lib/room-schedule";

const GUIDE = docsEntry("/docs/close-a-room");
const sections = {
  close: { id: "close", title: "Close a room" },
  reopen: { id: "reopen", title: "Reopen" },
  duplicate: { id: "duplicate", title: "Duplicate" },
  readable: { id: "readable", title: "What stays readable" },
  retention: { id: "retention", title: "How long room data is kept" },
} as const;

export const metadata: Metadata = {
  title: GUIDE.title,
  alternates: { canonical: GUIDE.href },
  description: GUIDE.summary,
};

const CONTACT_EMAIL = process.env.NEXT_PUBLIC_LEGAL_CONTACT_EMAIL || "";

/** The guides share the base deletion rule with privacy and terms. */
export default function CloseARoomPage() {
  return (
    <DocsGuide
      entry={GUIDE} updated="29 December 2026"
      details={{
        facts: {
          who: "Organization administrator",
          plan: `${FREE.planName} or ${PREMIUM.planName}`,
          audience: "A browser with cookies enabled to participate. No account needed.",
        },
        contents: Object.values(sections),
        product: { href: "/live-qa", title: "Live Q&A" },
      }}
      intro={<>
        <p>
          Closing a room ends participation. Questions keep their votes and answers. This guide
          covers what closing does, reopening and duplicating a room, and how long AskOne keeps room
          data.
        </p>
      </>}
    >
      <GuideSteps>
        <GuideStep {...sections.close} shot={<GuideShot scene="close" />}>
          <p>
            Select <strong>Close room</strong> on the room&rsquo;s console, or in the room&rsquo;s{" "}
            <strong>&hellip;</strong> menu on the Rooms page, and confirm. Only administrators can close
            a room. Closing:
          </p>
          <ul>
            <li>ends the question timer and clears the votes about extra time.</li>
            <li>stops anyone new joining, and stops questions, votes and survey answers;</li>
            <li>
              closes every live survey at the same moment, and the results you shared go up for
              everyone, including on the projector;
            </li>
            <li>
              keeps the session&rsquo;s questions readable at the same link and on the projector.
            </li>
          </ul>
          <p>
            Closing does not delete the room, its questions or its survey results.
            Closing frees an active room slot unless the room is set to open by itself. {ROOM_RETENTION}
          </p>
        </GuideStep>

        <GuideStep {...sections.reopen} shot={<GuideShot scene="reopen" />}>
          <p>
            <strong>Reopen for participants</strong>, on a closed room&rsquo;s console, lets people join,
            ask, vote and answer again. The room starts a new session with a fresh participant count.
            The code and link stay the same.
          </p>
          <p>
            You can also schedule the room to reopen automatically. {automaticOpeningNote("reopens")}{" "}
            {SCHEDULE_VISITS}
          </p>
          <p>
            {CARRY_OVER_HELP.on} {CARRY_OVER_HELP.stays} {CARRY_OVER_HELP.off}{" "}
            <strong>Earlier</strong> {CARRY_OVER_HELP.earlier} Your exports cover the whole room, including earlier survey results.
          </p>
          <p>
            While the room is open, moderators and administrators can bring a question back from any past session.
            In Earlier, open the question’s … menu and choose <strong>Move to the current session</strong>.
            The question keeps its status, votes, comments and pin.
          </p>
          <p>
            Reopening keeps the moderation setting and uses your current participant limit.
            A room set to open by itself already counts as active, so you can reopen it at the limit.
            If the room is inactive and all slots are taken, free a slot first.
            A room started without an account, in Zoom, Google Meet, Google Slides or ChatGPT, cannot be reopened
            unless you first keep it in an organization, as the{" "}
            <Link href="/docs/zoom">Zoom</Link> and <Link href="/docs/meet">Google Meet</Link> guides
            describe under &ldquo;Keeping your rooms in AskOne&rdquo;.
          </p>
        </GuideStep>

        <GuideStep {...sections.duplicate} shot={<GuideShot scene="duplicate" />}>
          <p>
            Choose <strong>Duplicate</strong> from the … menu on the console or the Rooms page
            to create an upcoming room with a new code. Its first session
            starts when you open it. It keeps the name, description, moderation setting, vote limit,
            time per question, survey drafts and copies of surveys launched in the current or most recent session.
            All the surveys in the copy are drafts. It leaves out the start time, questions, votes,
            participants or answers. You can duplicate a room in any state, and the copy counts toward
            your {MAX_PREPARED_ROOMS} upcoming rooms.
          </p>
          <ReadingCallout kind="Tip">
            <p>Reopen keeps the same room and link. Duplicate gives the copy its own link.</p>
          </ReadingCallout>
        </GuideStep>

      </GuideSteps>

      <DocsSection {...sections.readable}>
        <ul>
          <li>
            The room&rsquo;s link: anyone who has it can read the approved and answered questions, with
            your comments. Asking and voting are off.
          </li>
          <li>The projector, which says the room is closed.</li>
          <li>
            The room&rsquo;s console, with a <strong>Report</strong> for the session that ended.
            Administrators can export the whole room with a Session column. If AskOne emails you a
            copy when you close, it covers the session that just ended (see{" "}
            <Link href="/docs/survey-results">View survey results</Link>).
          </li>
        </ul>
        <p>
          Only upcoming rooms can be deleted from the console, with <strong>Delete room</strong>. Once a room has opened, it stays readable until automatic deletion.
        </p>
      </DocsSection>

      <DocsSection {...sections.retention}>
        <h3>Organization rooms</h3>
        <OrganizationRetention />
        <p>
          To have a room deleted sooner, tell us which one.{" "}
          {CONTACT_EMAIL ? (
            <>
              Ask us at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> and we will.
            </>
          ) : (
            <>Write to the postal address under Support and we will.</>
          )}
        </p>

        <h3>Rooms started without an account</h3>
        <ZoomRetention />
        <p>
          What AskOne stores about participants, and for how long, is in the{" "}
          <Link href="/privacy">Privacy Policy</Link>.
        </p>
      </DocsSection>
    </DocsGuide>
  );
}
