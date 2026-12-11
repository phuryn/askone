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
import { ORGANIZATION_CLOSED_RETENTION_DAYS } from "@/lib/organization-retention";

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

/** Retention is the one part of this guide that is a promise, so none of it is
 *  written fresh. Organization rooms render the shared `OrganizationRetention`
 *  statement and anonymous rooms the shared `ZoomRetention` one: the same
 *  paragraphs `/privacy`, `/terms`, `/docs/zoom` and `/docs/meet` publish, with
 *  their numbers checked against SQL (`tests/unit/organization-retention.test.ts`,
 *  `zoom-legal-agreement.test.ts`). `tests/unit/docs-close-a-room.test.ts` pins
 *  the guide's own sentences around them. */
export default function CloseARoomPage() {
  return (
    <DocsGuide
      entry={GUIDE}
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
          Closing a room ends the session&rsquo;s participation without deleting anything. This guide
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
            <li>stops anyone new joining, and stops questions, votes and survey answers;</li>
            <li>
              closes every live survey at the same moment, and the results you shared go up for
              everyone, including on the projector;
            </li>
            <li>
              keeps everything else: the link still opens the room to read its questions and its
              Answered view, and the projector keeps working.
            </li>
          </ul>
          <p>
            Closing does not delete the room, its questions or its survey results, and a closed room no
            longer counts toward your plan&rsquo;s open-room limit. It does start the{" "}
            {ORGANIZATION_CLOSED_RETENTION_DAYS} days after which the room is deleted (below).
          </p>
        </GuideStep>

        <GuideStep {...sections.reopen} shot={<GuideShot scene="reopen" />}>
          <p>
            <strong>Reopen for participants</strong>, on a closed room&rsquo;s console, lets people join,
            ask, vote and answer again. It continues the same session: the questions, votes and results
            are all still there, and the room&rsquo;s open time counts from the reopen. Reopening needs a free open-room slot, keeps the room&rsquo;s moderation
            setting and does not relaunch closed surveys. It also applies your organization&rsquo;s
            current plan to the room, so an upgrade since the room opened raises its participant limit.
            A room started without an account, in Zoom, Google Meet, Google Slides or ChatGPT, cannot be reopened
            unless you first keep it in an organization, as the{" "}
            <Link href="/docs/zoom">Zoom</Link> and <Link href="/docs/meet">Google Meet</Link> guides
            describe under &ldquo;Keeping your rooms in AskOne&rdquo;.
          </p>
        </GuideStep>

        <GuideStep {...sections.duplicate} shot={<GuideShot scene="duplicate" />}>
          <p>
            <strong>Duplicate</strong> starts a new session from an old one. The copy is an upcoming room
            with a new code. It keeps the name, the description, the moderation setting and a draft of
            every survey, ready to launch again, but none of the start time, questions, votes,
            participants or answers. You can duplicate a room in any state, and the copy counts toward
            your {MAX_PREPARED_ROOMS} upcoming rooms.
          </p>
          <ReadingCallout kind="Tip">
            <p>Reopen continues a session; Duplicate starts a new one.</p>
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
            The room&rsquo;s console, for your organization&rsquo;s members, with the Report and, for
            administrators, the exports (see <Link href="/docs/survey-results">View survey
            results</Link>).
          </li>
        </ul>
        <p>
          Only upcoming rooms can be deleted from the console, with <strong>Delete room</strong>. A room
          that has been opened stays readable as described here until it is deleted,{" "}
          {ORGANIZATION_CLOSED_RETENTION_DAYS} days after it closes.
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
