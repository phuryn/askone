import type { Metadata } from "next";
import Link from "next/link";
import { DocsGuide } from "@/components/DocsGuide";
import { GuideStep, GuideSteps, ReadingCallout, ReadingText } from "@/components/kit/Reading";
import { ProductShot } from "@/components/screens/ProductShot";
import { docsEntry } from "@/lib/docs";
import { MAX_PREPARED_ROOMS, MAX_ROOM_NAME } from "@/lib/limits";
import { MODERATION_CHOICES } from "@/lib/moderation-copy";
import { ROOM_RETENTION } from "@/lib/organization-retention";
import { FREE, PREMIUM } from "@/lib/plan";
import { DEFAULT_ROOM_NAME } from "@/lib/room-request";
import { AUTO_OPEN_LABEL, ACTIVE_ROOM_DEFINITION, FREE_ROOM_SLOT, CARRY_OVER_HELP, SCHEDULE_VISITS, automaticOpeningNote } from "@/lib/room-schedule";
import { siteHost } from "@/lib/site-url";

/* The host a reader types or sees: `askone.org` in production, the hosted
   development site's own on that site (`2026-12-04`). */
const HOST = siteHost();

const GUIDE = docsEntry("/docs/open-a-room");
const signIn = { id: "sign-in-and-your-organization", title: "Sign in and your organization" };
const create = { id: "create-a-room", title: "Create a room" };
const prepare = { id: "prepare-a-room-for-later", title: "Prepare a room for later" };
const limits = { id: "how-many-rooms-can-be-open", title: "How many rooms can be active" };

export const metadata: Metadata = {
  title: GUIDE.title,
  alternates: { canonical: GUIDE.href },
  description: GUIDE.summary,
};

const rooms = (count: number) => `${count} active ${count === 1 ? "room" : "rooms"}`;

/** Every control named here is a label in `OpenRoomForm.tsx`, `room-actions.ts`
 *  or `HostRooms.tsx`, pinned by `tests/unit/docs-open-a-room.test.ts`. The
 *  numbers come from the constants the transactions enforce, and the three
 *  moderation sentences from the module the New room form renders. */
export default function OpenARoomPage() {
  return (
    <DocsGuide entry={GUIDE} updated="29 December 2026" details={{
      facts: {
        who: "Organization administrator",
        plan: `${FREE.planName} or ${PREMIUM.planName}`,
        audience: "A browser with cookies enabled to participate. No account needed.",
      },
      contents: [signIn, create, prepare, limits],
      product: { href: "/live-qa", title: "Live Q&A" },
    }}>
      <ReadingText>
        <p>
          A room has a six-character join code, a link your audience opens on their phones and a console
          where you run the Q&amp;A. You can use the same room for every session. This guide covers signing in, creating a
          room, and opening it now or later.
        </p>
      </ReadingText>

      <GuideSteps>
        <GuideStep {...signIn} shot={<ProductShot scene="rooms" />}>
          <ol>
            <li>
              At <Link href="/">{HOST}</Link>, choose <strong>Start free</strong> to create an
              account, or <strong>Sign in</strong> if you have one.
            </li>
            <li>
              When you sign up, AskOne creates an organization for you automatically. If you sign up
              through an invitation, you join the organization that invited you. Your rooms, plan
              and team belong to your organization.
            </li>
            <li>
              You land on <strong>Rooms</strong>, which lists the organization&rsquo;s rooms under{" "}
              <strong>Live</strong>, <strong>Upcoming</strong>, <strong>Closed until next session</strong> and <strong>Past</strong>.
            </li>
          </ol>
          <p>
            Administrators create, open and close rooms. Moderators see the same rooms and run their
            questions and surveys; see <Link href="/docs/moderation">Moderation</Link>.
          </p>
        </GuideStep>

        <GuideStep {...create} shot={<ProductShot scene="create" />}>
          <ol>
            <li>Select <strong>New room</strong>.</li>
            <li>
              Under <strong>Name</strong>, name the room, in up to {MAX_ROOM_NAME} characters. Your
              audience sees it at the top of the room. Left empty, the room is called
              &ldquo;{DEFAULT_ROOM_NAME}&rdquo;.
            </li>
            <li>
              In <strong>Starts (optional)</strong>, choose a future date and time for the first session
              or leave it blank.
            </li>
            <li>
              Under <strong>Moderation</strong>, choose who reads questions before the room sees them.{" "}
              <strong>AI moderation</strong> is selected for you; the three choices are below.
            </li>
            <li>
              Set <strong>Votes per person</strong> to No limit or choose 1 to 5 open questions per person.
              Lowering the limit later keeps votes already given.
            </li>
            <li>
              Leave <strong>Time for each question</strong> off or choose 3, 5, 8 or 10 minutes.
              You start each timer yourself. For <Link href="/lean-coffee">Lean Coffee</Link>, start
              with 3 votes and 5 minutes. Both settings are on every plan.
            </li>
            <li>
              Choose <strong>Open now</strong> to take questions straight away, or{" "}
              <strong>Save as upcoming</strong> to prepare the room for later. Entering a start time
              makes Save as upcoming the default button and sets the room to open by itself.
            </li>
          </ol>
          <ul>
            {MODERATION_CHOICES.map(choice => (
              <li key={choice.mode}>
                <strong>{choice.title}</strong> &mdash; {choice.hint}
              </li>
            ))}
          </ul>
          <p>
            The room then appears on <strong>Rooms</strong>, under <strong>Live</strong>, or under{" "}
            <strong>Upcoming</strong> if you saved it for later. Select it to open its console: the join
            code and link, the questions, the surveys, and <strong>Room settings</strong> (on a phone,
            select <strong>Settings</strong> first), where an administrator can change the name, moderation,
            vote limit, timer and description at any time. The description is for the people
            who run the room; the audience does not see it. Use <strong>Next session</strong> in an upcoming,
            live or closed room to set its date and repeat, then copy the invite or add it to a calendar.
          </p>
          <p>
            While the room is live, choose a future time more than two hours after this session began.
            If you opened at 09:00, you can schedule another session for 11:01 or later.
            A repeating schedule skips any dates that have passed and any start within those two hours.
          </p>
          <p>
            <strong>{AUTO_OPEN_LABEL}</strong> is on by default for new schedules.{" "}
            {automaticOpeningNote("opens")} {SCHEDULE_VISITS} Opening up to 24 hours early starts that session. If you close it after a rehearsal, it won’t open again at the same time.{" "}
            {ROOM_RETENTION}
          </p>
          <p>
            In a repeating room, you can choose <strong>Carry over unanswered questions</strong>.{" "}
            {CARRY_OVER_HELP.on} {CARRY_OVER_HELP.stays} {CARRY_OVER_HELP.off}{" "}
            <strong>Earlier</strong> {CARRY_OVER_HELP.earlier}
          </p>
        </GuideStep>

        <GuideStep {...prepare} shot={<ProductShot scene="prepared" />}>
          <ReadingCallout kind="Tip">
            <p>
              An upcoming room already has its code, link and QR code, so you can put them on a slide or
              in an invitation. With automatic opening on, the link shows when asking opens in each
              participant&rsquo;s time zone. A phone left on that page switches to the room when it
              opens. In the meantime you can edit its details and draft its surveys.
            </p>
          </ReadingCallout>
          <p>
            If you open sessions manually, select <strong>Open now</strong> in the console when the
            session starts.
            An upcoming room you no longer need can be deleted: <strong>Delete room</strong> is in the
            room&rsquo;s <strong>&hellip;</strong> menu, asks you to confirm, and removes its draft
            surveys too. Only upcoming rooms can be deleted.
          </p>
          <p>
            An organization can hold up to {MAX_PREPARED_ROOMS} upcoming rooms. Only those set to open by themselves count toward
            the active room limit below.
          </p>
        </GuideStep>
      </GuideSteps>

      <ReadingText>
        <h2 id={limits.id}>{limits.title}</h2>
        <ul>
          <li>
            <strong>{FREE.planName}</strong>: {rooms(FREE.activeRoomLimit)} at a time.
          </li>
          <li>
            <strong>{PREMIUM.planName}</strong>: up to {rooms(PREMIUM.activeRoomLimit)} at a time.
          </li>
        </ul>
        <p>
          {ACTIVE_ROOM_DEFINITION} It counts once, even when both apply. At the limit, you’ll see
          which rooms are active when you try to add another. {FREE_ROOM_SLOT} Your draft stays in the form
          while you open a room in a new tab. Then try again.
        </p>
        <p>
          If you need to open a room now, you can stop another room opening by itself
          and open yours in one step. Choose a room that hasn’t opened yet or one that’s closed.
          It keeps its date. Once you have space,
          you can turn opening by itself back on under Next session in that room.
        </p>
        <p>
          A downgrade leaves active rooms and their schedules alone. They can still open, even early.
          Get below your new limit before adding another active room.
        </p>
        <p>
          Every plan includes
          Q&amp;A, surveys, the projector, moderation and moderators; plans differ in capacity and
          branding, and belong to the organization rather than to a person. See{" "}
          <Link href="/pricing">Pricing</Link>, and{" "}
          <Link href="/docs/invite-participants">Invite participants</Link> for how many people each
          room admits.
        </p>
        <p>
          You can also start a temporary room without an account, from{" "}
          <Link href="/docs/zoom">Zoom</Link>, <Link href="/docs/meet">Google Meet</Link>,{" "}
          <Link href="/docs/slides">Google Slides</Link> or <Link href="/docs/chatgpt">ChatGPT</Link>.
        </p>
      </ReadingText>
    </DocsGuide>
  );
}
