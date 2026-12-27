import { ACTIVE_ROOM_DEFINITION } from "@/lib/room-schedule";
import type { Metadata } from "next";
import Link from "next/link";
import { ComparisonTable, LanderHead, LanderSection, type ComparisonRow } from "@/components/kit";
import { Film } from "@/components/kit/Film";
import { PairedShots, ReadingText } from "@/components/kit/Reading";
import { ProductPage } from "@/components/screens/ProductPage";
import { ProductShot } from "@/components/screens/ProductShot";
import { apiCreateSurveyInput } from "@/lib/api-contract";
import { BAN_DURATION_HOURS } from "@/lib/ban";
import { PREMIUM_BRANDING_OFFER } from "@/lib/branding";
import { COMPETITOR_FACTS_CHECKED, OTHER_TOOLS_CHECKED, SLIDO_FACTS } from "@/lib/competitor-facts";
import { demoRoomCode } from "@/lib/demo-config";
import { DEMO_FILM } from "@/lib/demo-film";
import { SLIDES_FRESH_INSTALL_CAVEAT, SLIDES_FRESH_INSTALL_SHORT } from "@/lib/google-slides-copy";
import { MAX_QUESTION, MAX_SURVEYS_PER_ROOM } from "@/lib/limits";
import { MAX_MODERATION_CONTEXT } from "@/lib/limits";
import { MODERATION_CHOICES } from "@/lib/moderation-copy";
import { AI_MODERATION_MEASUREMENT } from "@/lib/moderation-measurement";
import { ROOM_RETENTION } from "@/lib/organization-retention";
import { FREE, PREMIUM } from "@/lib/plan";
import { siteUrl } from "@/lib/site-url";
import { demoFilmStructuredData, jsonLd } from "@/lib/structured-data";
import { ZOOM_LIFETIME_SENTENCE } from "@/lib/zoom-policy";

const [shortScale, longScale] = apiCreateSurveyInput.shape.scale.unwrap().options.map(option => option.value);

const pageTitle = "Slido Alternative: Free Live Q&A and Polls";
const heading = "A free Slido alternative for live Q&A and polls";
const description =
  `Compare AskOne and Slido. AskOne gives you live Q&A, polls, word clouds and free AI moderation ` +
  `for up to ${FREE.participantCap.toLocaleString("en-US")} people per room, no audience account.`;

export const metadata: Metadata = {
  title: pageTitle,
  description,
  alternates: { canonical: "/slido-alternative" },
};

const roomWord = (count: number) => (count === 1 ? "room" : "rooms");

export default function SlidoAlternativePage() {
  const demoCode = demoRoomCode();
  const freeCap = FREE.participantCap.toLocaleString("en-US");
  const premiumCap = PREMIUM.participantCap.toLocaleString("en-US");
  const supporting = [
    { href: "/pricing", label: "See pricing" },
    ...(demoCode ? [{ href: `/r/${demoCode}`, label: "Try the live demo room" }] : []),
  ];
  const closingSupporting = demoCode ? [{ href: `/r/${demoCode}`, label: "Try the demo room" }] : [];

  const rows: ComparisonRow[] = [
    {
      feature: "Participant limit",
      ours: `Up to ${freeCap} participants per room (no monthly pool)`,
      theirs: SLIDO_FACTS.participantLimit,
    },
    {
      feature: "Active rooms or events",
      ours: `${FREE.activeRoomLimit} active ${roomWord(FREE.activeRoomLimit)} at a time (${PREMIUM.activeRoomLimit} on ${PREMIUM.planName}). ${ACTIVE_ROOM_DEFINITION}`,
      theirs: SLIDO_FACTS.activeRooms,
    },
    {
      feature: "Audience Q&A",
      ours: `Questions (up to ${MAX_QUESTION} characters) and upvotes`,
      theirs: SLIDO_FACTS.qa,
    },
    {
      feature: "Polls, quizzes and word clouds",
      ours: `Up to ${MAX_SURVEYS_PER_ROOM} surveys per room on every plan: choice polls, ${shortScale}- or ${longScale}-point ratings, word clouds and quizzes in the same room`,
      theirs: SLIDO_FACTS.pollsAndQuizzes,
    },
    {
      feature: "Hold questions for approval",
      ours: "Included free (AI moderation, human moderation or no moderation; switch mid-session)",
      theirs: SLIDO_FACTS.moderation,
    },
    {
      feature: "Moderators / co-hosts",
      ours: "Included free (administrator and moderator roles on every plan)",
      theirs: SLIDO_FACTS.moderators,
    },
    {
      feature: "Audience account required",
      ours: "No",
      theirs: SLIDO_FACTS.audienceAccount,
    },
    {
      feature: "Meeting and slide apps",
      ours: `Browser, Zoom app, Google Meet add-on, Google Slides join slide (${SLIDES_FRESH_INSTALL_SHORT})`,
      theirs: SLIDO_FACTS.meetingAndSlideApps,
    },
    {
      feature: "AI tools and API",
      ours: "AskOne for ChatGPT, the AskOne plugin for Claude, hosted MCP server, REST API",
      theirs: SLIDO_FACTS.aiToolsAndApi,
    },
    {
      feature: "Post-session export",
      ours: `Closed-room Report (totals), readable Q&A in the room until deletion, and CSV export of Q&A and aggregate survey results (by admins on ${FREE.planName} and ${PREMIUM.planName})`,
      theirs: SLIDO_FACTS.postSessionExport,
    },
    {
      feature: "Paid entry point",
      ours: (
        <>
          {PREMIUM.planName}: up to {PREMIUM.activeRoomLimit} active {roomWord(PREMIUM.activeRoomLimit)},{" "}
          up to {premiumCap} participants per room, custom branding, one plan for the whole
          organization. See <Link href="/pricing">Pricing</Link>.
        </>
      ),
      theirs: SLIDO_FACTS.paidEntryPoint,
    },
  ];

  return (
    <ProductPage
      title={heading}
      description="AskOne gives you live Q&A with upvotes, polls, rating scales, quizzes, word clouds and optional AI or human moderation on the free plan. Your audience joins from a phone or laptop browser with a link or QR code, with no account and nothing to install."
      primary={{ href: "/sign-up", label: "Start free" }}
      supporting={supporting}
      closingSupporting={closingSupporting}
      hero={<ProductShot scene="phone" />}
      heroNote={
        <>
          We build AskOne (<Link className="lander__detail-link" href="/about">About AskOne</Link>). Every Slido
          figure on this page comes from Slido&rsquo;s own pricing and help pages, checked on{" "}
          {COMPETITOR_FACTS_CHECKED}.
        </>
      }
      closingNote={SLIDO_FACTS.trademarkNotice}
    >
      <LanderSection>
        <LanderHead>AskOne vs Slido at a glance</LanderHead>
        <ComparisonTable
          caption="AskOne Free compared with Slido Basic"
          oursLabel={`AskOne (${FREE.planName})`}
          theirsLabel={SLIDO_FACTS.planName}
          rows={rows}
        />
      </LanderSection>

      <LanderSection id="demo-film">
        <LanderHead>Watch AskOne in {DEMO_FILM.seconds} seconds</LanderHead>
        <Film
          video={DEMO_FILM.video}
          poster={DEMO_FILM.poster}
          captions={DEMO_FILM.captions}
          width={DEMO_FILM.width}
          height={DEMO_FILM.height}
          label={DEMO_FILM.title}
          caption={
            <>
              {DEMO_FILM.title}. {DEMO_FILM.description} Narrated, with English captions. Also on{" "}
              <a className="lander__detail-link" href={DEMO_FILM.youtube} target="_blank" rel="noopener noreferrer">YouTube</a>.
            </>
          }
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd(demoFilmStructuredData(siteUrl(), "/slido-alternative")) }}
        />
      </LanderSection>

      <LanderSection>
        <ReadingText>
          <h2>Where AskOne and Slido differ</h2>

          <h3>Moderation is free on every AskOne plan</h3>
          <p>
            Slido Basic includes up to 10 co-hosts per event, so teammates can answer, highlight,
            archive or delete questions after they go live. Holding a new question back until someone
            approves it is not on Basic or on Engage ({SLIDO_FACTS.engagePrice}). It starts on
            Professional ({SLIDO_FACTS.professionalPrice}).
          </p>
          <p>
            On AskOne, every plan includes all three room modes (with <Link href="/ai-moderation">AI moderation</Link>{" "}
            as the default), and an administrator can switch modes mid-session:
          </p>
          <ul>
            {MODERATION_CHOICES.map(({ mode, title, hint }) => (
              <li key={mode}>
                <strong>{title}:</strong> {hint}
              </li>
            ))}
          </ul>
          <p>
            The AI never deletes a question. A moderator can review and approve whatever it held back,
            and moderators can also ban an abusive participant from your organization&rsquo;s rooms
            for {BAN_DURATION_HOURS} hours.
          </p>
          <p>
            On the AI setting, only the question text, the room&rsquo;s name and up to{" "}
            {MAX_MODERATION_CONTEXT} characters of its description go to the model. No participant
            name, cookie or IP address is sent. {AI_MODERATION_MEASUREMENT} Display names and new
            word-cloud answers are screened separately in every room. See the{" "}
            <Link href="/docs/moderation">moderation guide</Link> for how each mode works.
          </p>
        </ReadingText>
        <ProductShot scene="create" />
      </LanderSection>

      <ReadingText>
        <h3>Polls, ratings, quizzes and word clouds share one link with Q&amp;A</h3>
        <p>
          Slido Basic allows 3 polls and 1 quiz per slido. Running more polls means creating another
          event with a new join code.
        </p>
        <p>
          AskOne keeps <Link href="/live-qa">live Q&amp;A</Link> and up to {MAX_SURVEYS_PER_ROOM}{" "}
          <Link href="/polls">surveys</Link> per room on every plan inside the same room. You can
          draft surveys before the session, run several surveys live alongside Q&amp;A, and decide
          whether results are shared. Shared totals of a live poll appear on the phones of people who
          have answered it; when no survey is live, the most recently closed set shows its shared results
          on phones and the projector wall. Survey types include single- or
          multi-choice polls, {shortScale}- or {longScale}-point ratings, word clouds and
          single-choice quizzes whose correct answer shows once you close them with the results
          shared.
        </p>
      </ReadingText>

      <LanderSection>
        <ReadingText>
          <h3>Google Meet, Zoom, slides and AI assistants</h3>
          <p>
            Both AskOne and Slido have <Link href="/zoom">Zoom</Link> apps and work in any phone or
            desktop browser.
          </p>
          <ul>
            <li>
              <strong>Google Meet:</strong> <Link href="/google-meet">AskOne for Google Meet</Link>{" "}
              runs natively inside Google Meet as a Workspace add-on. The question wall sits on
              Meet&rsquo;s main stage while your moderation and poll controls stay in the side panel,
              for a room you start with your Google account in Meet or Slides.
              Slido does not list a native Google Meet app.
            </li>
            <li>
              <strong>Google Slides:</strong> <Link href="/google-slides">AskOne for Google Slides</Link>{" "}
              comes through the same Google Workspace add-on as Meet and inserts and updates a join
              slide with your room code, link and QR code, while host controls and the projector wall
              open in browser tabs. {SLIDES_FRESH_INSTALL_CAVEAT} Slido has a Google Slides add-on as
              well.
            </li>
            <li>
              <strong>ChatGPT, Claude and MCP:</strong> Open a room, launch polls, review questions
              and turn the session into a recap or FAQ using{" "}
              <Link href="/chatgpt">AskOne for ChatGPT</Link>, the{" "}
              <Link href="/claude">AskOne plugin for Claude</Link>, our{" "}
              <Link href="/mcp">hosted MCP server or the REST API</Link>.
            </li>
            <li>
              <strong>PowerPoint, Microsoft Teams and Webex:</strong> Slido has native integrations
              for all three. AskOne does not have a PowerPoint add-in, a Microsoft Teams app or a
              Webex integration; in Teams, share the room link in the meeting chat.
            </li>
          </ul>
        </ReadingText>
        <ProductShot scene="meet-stage" />
      </LanderSection>

      <ReadingText>
        <h3>Organization pricing with no per-presenter seats</h3>
        <p>
          Slido&rsquo;s annual plans do not offer monthly billing ({SLIDO_FACTS.oneTimeEventPasses})
          and charge per member who creates events.
        </p>
        <p>
          AskOne&rsquo;s {FREE.planName} plan has no credit card and no trial clock. Each room admits
          up to {freeCap} participants, and there is no monthly participant pool or reset. When you
          outgrow {FREE.activeRoomLimit} active {roomWord(FREE.activeRoomLimit)} or {freeCap} participants
          per room, one {PREMIUM.planName} plan covers your whole organization, up to{" "}
          {PREMIUM.activeRoomLimit} active {roomWord(PREMIUM.activeRoomLimit)} at a time, up to{" "}
          {premiumCap} participants per room, and <Link href="/custom-branding">custom branding</Link>{" "}
          ({PREMIUM_BRANDING_OFFER}). Nobody pays per presenter. See{" "}
          <Link href="/pricing">Pricing</Link> for current rates handled by Clerk.
        </p>
      </ReadingText>

      <LanderSection>
        <ReadingText>
          <h2>How AskOne fits common sessions</h2>

          <h3>Webinars and virtual events</h3>
          <p>
            Share the room link or QR code in chat or on a slide. Attendees join in a browser with no
            account, or through the AskOne panel in Zoom or Google Meet. You can prepare the room and
            draft polls ahead of time, then open the room when you are ready.
          </p>

          <h3>Conference talks and hybrid events</h3>
          <p>
            Put one link and QR code on your opening slide so in-room and remote attendees use the
            same room for both Q&amp;A and polls. Put the separate projector wall on the hall screen
            or share it in your call while you moderate from the host console. Run one track per room, with up to{" "}
            {FREE.activeRoomLimit} active rooms at a time on {FREE.planName}, or up to{" "}
            {PREMIUM.activeRoomLimit} on {PREMIUM.planName}.
          </p>

          <h3>Company all-hands and town halls</h3>
          <p>
            Turn on human moderation or the AI first pass before questions hit the main screen.
            Invite teammates as moderators to approve, pin or comment on questions without giving
            them administrator rights to open or close rooms. Administrator and moderator roles come
            with every plan. Participants ask without an account, and a display name is optional.
            Administrators can export Q&amp;A and aggregate survey results as CSV
            on {FREE.planName} and {PREMIUM.planName}.
          </p>

          <h3>University lectures, graduate seminars and classes</h3>
          <p>
            {FREE.planName} rooms admit up to {freeCap} students with no student accounts. Use
            upvotes to surface the questions most of the class wants answered, or run a choice poll
            so students vote on which topic to cover next. When an administrator closes the room,
            anyone with the link can still read approved and answered questions until deletion. {ROOM_RETENTION}
          </p>
        </ReadingText>
        <PairedShots>
          <ProductShot scene="window" />
          <ProductShot scene="join-wall" />
        </PairedShots>
      </LanderSection>

      <ReadingText>
        <h2>When Slido (or another tool) is the better choice</h2>
        <p>AskOne is not built for every setup. Pick another tool when it matches your constraints:</p>
        <ul>
          <li>
            <strong>Choose Slido</strong> if your company already pays for Webex, if you need a
            native PowerPoint add-in or Microsoft Teams app, if your IT team requires single sign-on
            (AskOne does not offer SSO/SAML) or already approved Slido, or if you need multiple free
            events open at the same time and do not need moderation.
          </li>
          <li>
            <strong>Choose Mentimeter</strong> if your whole session is a slide deck with interactive
            polls and word clouds built into the slides. See{" "}
            <Link href="/mentimeter-alternative">AskOne vs Mentimeter</Link>.
          </li>
          <li>
            <strong>Choose Claper</strong> if you need open-source software (AGPL-3.0) that you can
            self-host with Docker. Claper&rsquo;s moderation guide describes deleting messages, banning
            users and pinning messages, and no queue that holds questions for approval.
          </li>
          <li>
            <strong>Choose Kahoot</strong> if you want classroom quiz games with points, leaderboards
            and real-time scores. AskOne quizzes can show the correct answer and room totals once closed, without
            individual scores.
          </li>
        </ul>
        <p>
          Claper details come from its own site, docs and licence, read on {OTHER_TOOLS_CHECKED.claper}; Kahoot&rsquo;s
          from its own site, read on {OTHER_TOOLS_CHECKED.kahoot}.
        </p>
      </ReadingText>

      <ReadingText>
        <h2>Frequently asked questions</h2>

        <h3>Is Slido free, and where does Slido Basic stop?</h3>
        <p>
          Yes. Slido Basic is free forever with no credit card required. It includes unlimited
          audience Q&amp;A for up to 100 participants per event, 3 polls, 1 quiz and up to 10
          co-hosts. It stops at the fourth poll, the 101st participant device in an event, and
          question moderation, which requires Slido Professional ({SLIDO_FACTS.professionalPriceShort}).
        </p>

        <h3>Which Slido alternative works for webinars without requiring attendees to create an account?</h3>
        <p>
          AskOne works for webinars with no attendee account, app or download. Share the room link or
          QR code, or run AskOne inside Zoom or Google Meet. {FREE.planName} rooms support up to{" "}
          {freeCap} participants per room with live Q&amp;A, up to {MAX_SURVEYS_PER_ROOM} surveys
          per room and AI moderation included.
        </p>

        <h3>Which Slido alternative lets a conference speaker run polls and Q&amp;A from the same link?</h3>
        <p>
          AskOne runs Q&amp;A, choice polls, {shortScale}- or {longScale}-point ratings, quizzes and
          word clouds inside one room at one join link and QR code. Attendees switch between asking
          questions and answering live polls on the same screen.
        </p>

        <h3>What works for a hybrid conference where in-room and remote attendees both submit questions live?</h3>
        <p>
          In-room attendees scan the QR code on AskOne&rsquo;s projector wall from their phones,
          while remote attendees open the same link in a browser or inside Zoom or Google Meet.
          Everyone votes in one ranked queue. For multi-track conferences, {FREE.planName} allows{" "}
          {FREE.activeRoomLimit} active {roomWord(FREE.activeRoomLimit)} at a time. {PREMIUM.planName} allows
          up to {PREMIUM.activeRoomLimit} at once and up to{" "}
          {premiumCap} participants per room.
        </p>

        <h3>Can attendees or students submit questions between sessions, or revisit Q&amp;A after the talk?</h3>
        <p>
          You can prepare an organization room and share its link before a session starts. Once
          opened, an organization room stays open until an administrator closes it, so it can stay
          open between sessions or across multi-day events within your plan&rsquo;s active room limit.
          Once an administrator closes the room, asking and voting stop while anyone with the link
          can still read approved and answered questions until deletion. {ROOM_RETENTION} The closed-room Report shows the question and survey
          totals, and administrators can export the Q&amp;A and aggregate survey results as CSV. Rooms started without an account in Zoom, Google
          Meet, ChatGPT or Google Slides ({SLIDES_FRESH_INSTALL_SHORT}) follow a shorter anonymous
          lifecycle: {ZOOM_LIFETIME_SENTENCE}{" "}
          See <Link href="/docs/close-a-room">closing and keeping rooms</Link>.
        </p>

        <h3>Which Slido alternative fits a corporate all-hands or town hall?</h3>
        <p>
          For company all-hands and town halls, the main requirement is usually checking questions
          before they appear on screen. AskOne includes human moderation, AI moderation and
          administrator and moderator roles on every plan, including {FREE.planName}.
        </p>

        <h3>Which Slido alternative fits a graduate seminar or university lecture?</h3>
        <p>
          AskOne is free for up to {freeCap} students per room with no accounts needed. Students can
          upvote questions during a lecture or vote in a live poll on which topic to cover next.
          Larger lecture halls of up to {premiumCap} participants per room are covered on{" "}
          {PREMIUM.planName}.
        </p>

        <h3>Is there a cheaper Slido alternative when you need moderation or bigger rooms?</h3>
        <p>
          For rooms up to {freeCap} participants, AskOne includes moderation free, compared with
          Slido Professional at {SLIDO_FACTS.professionalAnnualUs}. For larger rooms up to{" "}
          {premiumCap} participants and up to {PREMIUM.activeRoomLimit} active{" "}
          {roomWord(PREMIUM.activeRoomLimit)} at once, AskOne {PREMIUM.planName} covers your whole
          organization under one plan with no per-presenter fees. See{" "}
          <Link href="/pricing">AskOne pricing</Link> for current rates handled by Clerk.
        </p>

        <h2>Try AskOne in your next session</h2>
        <p>
          Open a room in a few seconds, pick your moderation mode and share the link or QR code.
          {demoCode ? " Or test the live demo room first with no sign-up." : ""}
        </p>
      </ReadingText>
    </ProductPage>
  );
}
