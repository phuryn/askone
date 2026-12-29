import { ACTIVE_ROOM_DEFINITION } from "@/lib/room-schedule";
import type { Metadata } from "next";
import Link from "next/link";
import { ComparisonTable, LanderHead, LanderSection, type ComparisonRow } from "@/components/kit";
import { PairedShots, ReadingText } from "@/components/kit/Reading";
import { ProductPage } from "@/components/screens/ProductPage";
import { ProductShot } from "@/components/screens/ProductShot";
import { SurveyShot } from "@/components/screens/SurveyShot";
import { apiCreateSurveyInput } from "@/lib/api-contract";
import { PREMIUM_BRANDING_OFFER } from "@/lib/branding";
import { COMPETITOR_FACTS_CHECKED, MENTIMETER_FACTS } from "@/lib/competitor-facts";
import { demoRoomCode } from "@/lib/demo-config";
import { SLIDES_FRESH_INSTALL_CAVEAT, SLIDES_FRESH_INSTALL_SHORT } from "@/lib/google-slides-copy";
import { MAX_SURVEYS_PER_SESSION } from "@/lib/limits";
import { MAX_MODERATION_CONTEXT } from "@/lib/limits";
import { AI_MODERATION_MEASUREMENT } from "@/lib/moderation-measurement";
import { ROOM_RETENTION } from "@/lib/organization-retention";
import { FREE, PREMIUM } from "@/lib/plan";

const [shortScale, longScale] = apiCreateSurveyInput.shape.scale.unwrap().options.map(option => option.value);

const pageTitle = "Mentimeter Alternative: Free Live Q&A and Polls";
const heading = "A free Mentimeter alternative for live Q&A, polls and word clouds";
const description =
  `AskOne vs Mentimeter: on AskOne ${FREE.planName}, view and export results as CSV until the room is deleted. ` +
  `AI moderation for up to ${FREE.participantCap.toLocaleString("en-US")} people per room.`;

export const metadata: Metadata = {
  title: pageTitle,
  description,
  alternates: { canonical: "/mentimeter-alternative" },
};

const roomWord = (count: number) => (count === 1 ? "room" : "rooms");

export default function MentimeterAlternativePage() {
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
      feature: "Core setup",
      ours: `Live Q&A and up to ${MAX_SURVEYS_PER_SESSION} surveys per session alongside any deck or call`,
      theirs: MENTIMETER_FACTS.coreSetup,
    },
    {
      feature: "Free participant limit",
      ours: `Up to ${freeCap} participants per room (no monthly pool or reset)`,
      theirs: MENTIMETER_FACTS.participantLimit,
    },
    {
      feature: "Viewing results after a session",
      ours: `Closed-room Report shows question and survey totals; approved and answered questions stay readable in the room until deletion`,
      theirs: MENTIMETER_FACTS.viewingResults,
    },
    {
      feature: "Exporting results on free",
      ours: `CSV export of Q&A and aggregate survey results (by admins on ${FREE.planName} and ${PREMIUM.planName})`,
      theirs: MENTIMETER_FACTS.exportingOnFree,
    },
    {
      feature: "Active rooms or presentations",
      ours: `${FREE.activeRoomLimit} active ${roomWord(FREE.activeRoomLimit)} at a time (${PREMIUM.activeRoomLimit} on ${PREMIUM.planName}). ${ACTIVE_ROOM_DEFINITION}`,
      theirs: MENTIMETER_FACTS.activeRooms,
    },
    {
      feature: "Q&A moderation (hold for approval)",
      ours: "Included free. AI moderation works without a human moderator; you can also choose human or no moderation and switch mid-session",
      theirs: MENTIMETER_FACTS.moderation,
    },
    {
      feature: "Audience account required",
      ours: "No",
      theirs: MENTIMETER_FACTS.audienceAccount,
    },
    {
      feature: "Meeting and slide apps",
      ours: `Browser, Zoom app, Google Meet add-on, Google Slides join slide (${SLIDES_FRESH_INSTALL_SHORT})`,
      theirs: MENTIMETER_FACTS.meetingAndSlideApps,
    },
    {
      feature: "AI tools and API",
      ours: "AskOne for ChatGPT, the AskOne plugin for Claude, hosted MCP server, REST API",
      theirs: MENTIMETER_FACTS.aiToolsAndApi,
    },
    {
      feature: "Paid pricing model",
      ours: (
        <>
          One {PREMIUM.planName} plan covers the whole organization (up to {PREMIUM.activeRoomLimit}{" "}
          active {roomWord(PREMIUM.activeRoomLimit)}, up to {premiumCap} people per room, custom
          branding). See <Link href="/pricing">Pricing</Link>.
        </>
      ),
      theirs: MENTIMETER_FACTS.paidPricingModel,
    },
  ];

  return (
    <ProductPage
      title={heading}
      description={`Mentimeter’s free accounts created since 4 November 2026 hide some results until you upgrade. On AskOne ${FREE.planName}, your results stay visible after the session, until the room is deleted, and export as CSV, with live Q&A, polls, ratings, quizzes and word clouds alongside your own slides or video call, and AI moderation included.`}
      primary={{ href: "/sign-up", label: "Start free" }}
      supporting={supporting}
      closingSupporting={closingSupporting}
      hero={<SurveyShot kind="poll" />}
      heroNote={
        <>
          We build AskOne (<Link className="lander__detail-link" href="/about">About AskOne</Link>). Every Mentimeter
          and Slido figure on this page comes from that company&rsquo;s own plans and help pages, checked on{" "}
          {COMPETITOR_FACTS_CHECKED}.
        </>
      }
      closingNote={MENTIMETER_FACTS.trademarkNotice}
    >
      <LanderSection>
        <LanderHead>AskOne vs Mentimeter at a glance</LanderHead>
        <ComparisonTable
          caption="AskOne Free compared with Mentimeter Free"
          oursLabel={`AskOne (${FREE.planName})`}
          theirsLabel={MENTIMETER_FACTS.planName}
          rows={rows}
        />
      </LanderSection>

      <LanderSection>
        <ReadingText>
          <h2>What changes when you use AskOne instead of Mentimeter</h2>

          <h3>Your results stay visible after the session, until the room is deleted, and export as CSV on Free</h3>
          <p>
            Mentimeter now has two free plans depending on when you signed up (per Mentimeter&rsquo;s
            help centre, though its public plans page still shows only &ldquo;50&rdquo; participants
            a month):
          </p>
          <ul>
            <li>
              <strong>Accounts created after 4 November 2026:</strong> no participant cap during a
              session, but after the session you can view only limited results, and results on
              interactive and quiz slides stay hidden in the editor until you upgrade.
            </li>
            <li>
              <strong>Accounts created before 4 November 2026:</strong> 50 participants per month
              across all Menti Live sessions, resetting on your signup day, with one 8-hour overflow
              allowed each month.
            </li>
          </ul>
          <p>
            Neither Mentimeter free plan includes image, PDF or Excel export. Excel export starts on
            Basic.
          </p>
          <p>
            AskOne caps {FREE.planName} at {FREE.activeRoomLimit} active{" "}
            {roomWord(FREE.activeRoomLimit)} at a time and up to {freeCap} participants per room,
            counted per room with no monthly pool. An organization room stays open until an
            administrator closes it. When you close the room, approved and answered questions stay
            readable in the room until deletion. {ROOM_RETENTION} The closed-room Report keeps the question and survey totals (including surveys
            kept private from the room), and organization administrators can export the Q&amp;A and
            aggregate survey results as CSV on {FREE.planName} and {PREMIUM.planName}. See the{" "}
            <Link href="/docs/survey-results">survey results guide</Link> and{" "}
            <Link href="/docs/publish-a-survey">publishing a survey</Link>.
          </p>
        </ReadingText>
        <ProductShot scene="report" />
      </LanderSection>

      <LanderSection>
        <ReadingText>
          <h3>Moderate Q&amp;A without a moderator, and without Mentimeter Pro</h3>
          <p>
            Mentimeter puts Q&amp;A pre-approval on Pro ({MENTIMETER_FACTS.proModerationPrice}),
            Conference and Enterprise. It is not on Free or Basic.
          </p>
          <p>
            On AskOne, AI moderation does the approving for you, free: it screens questions for abuse
            and spam, publishes the clear ones at once and holds back the rest. One host can run the session alone.
          </p>
          <p>
            AskOne includes no moderation, <Link href="/ai-moderation">AI moderation</Link> and human
            moderation on every plan, including {FREE.planName}, and lets an administrator switch
            modes during the session. On AI moderation, the model checks only the question text, the
            room&rsquo;s name and up to {MAX_MODERATION_CONTEXT} characters of its description (no
            participant name, cookie or IP address) and holds anything unsure for a person. The AI
            never deletes a question; a moderator can review and approve whatever it held back.{" "}
            {AI_MODERATION_MEASUREMENT} Display names and new word-cloud answers are screened
            separately in every room.
          </p>
        </ReadingText>
        <ProductShot scene="create" />
      </LanderSection>

      <LanderSection>
        <ReadingText>
          <h3>Keep your own slides and video call</h3>
          <p>
            With Mentimeter, you build or import slides inside Mentimeter, and Google Slides
            embedding requires Pro. Google Meet is not listed on Mentimeter&rsquo;s integrations
            page.
          </p>
          <p>
            AskOne stays out of your deck. Keep your slides in whatever tool you use, share one link
            or QR code, and run <Link href="/live-qa">live Q&amp;A</Link> and up to{" "}
            {MAX_SURVEYS_PER_SESSION} <Link href="/polls">surveys</Link> per session (choice polls,{" "}
            {shortScale}- or {longScale}-point ratings, word clouds and single-choice quizzes) from:
          </p>
          <ul>
            <li>Any phone or desktop browser, with a separate projector wall for the room.</li>
            <li>
              <Link href="/zoom">Zoom</Link> and <Link href="/google-meet">Google Meet</Link> side
              panels, for a room you start there (with the live wall on Meet&rsquo;s main stage; a room
              started in Slides with the same Google account returns in Meet too).
            </li>
            <li>
              <Link href="/google-slides">Google Slides</Link>, where the add-on puts a join slide with
              your room code, link and QR code in your deck, and the host controls open in the browser.
              {SLIDES_FRESH_INSTALL_CAVEAT}
            </li>
            <li>
              ChatGPT and Claude, using <Link href="/chatgpt">AskOne for ChatGPT</Link> or the{" "}
              <Link href="/claude">AskOne plugin for Claude</Link>, plus our{" "}
              <Link href="/mcp">hosted MCP server and REST API</Link> to open rooms, launch polls and
              draft recaps.
            </li>
          </ul>
        </ReadingText>
        <PairedShots>
          <SurveyShot kind="rating" />
          <SurveyShot kind="cloud" />
        </PairedShots>
        <ProductShot scene="meet-stage" />
      </LanderSection>

      <ReadingText>
        <h3>One organization plan instead of per-presenter licences</h3>
        <p>
          Mentimeter charges per presenter ({MENTIMETER_FACTS.perPresenterRates}, at yearly billing). If four
          teammates run workshops or all-hands, each presenter needs a licence.
        </p>
        <p>
          AskOne&rsquo;s plans cover the whole organization. Administrator and moderator roles come
          with every plan: administrators open rooms and manage the plan; moderators approve
          questions and run surveys. Nobody pays per presenter. {PREMIUM.planName} also adds{" "}
          <Link href="/custom-branding">custom branding</Link> ({PREMIUM_BRANDING_OFFER}). See{" "}
          <Link href="/pricing">Pricing</Link> for current rates handled by Clerk.
        </p>
      </ReadingText>

      <ReadingText>
        <h2>Choosing between Mentimeter, Slido and AskOne</h2>
        <p>If you are weighing all three tools at once:</p>
        <ul>
          <li>
            <strong>Pick Mentimeter</strong> when the session is built as an interactive slide deck
            and you want 23+ slide formats inside the deck itself.
          </li>
          <li>
            <strong>Pick Slido</strong> when your team runs on Webex, PowerPoint or Microsoft Teams
            and needs unlimited free events without pre-approval moderation. See{" "}
            <Link href="/slido-alternative">AskOne vs Slido</Link>.
          </li>
          <li>
            <strong>Pick AskOne</strong> when you want live Q&amp;A, polls, word clouds, ratings
            and quizzes in one link with free AI or human moderation, CSV export on {FREE.planName},
            Google Meet support, or AI plugins and MCP.
          </li>
        </ul>

        <h2>When Mentimeter is the better choice</h2>
        <p>Stay with Mentimeter when its strengths are what your session actually needs:</p>
        <ul>
          <li>
            <strong>Your presentation lives inside the polling tool.</strong> AskOne is a live
            Q&amp;A and survey room, not a slide editor.
          </li>
          <li>
            <strong>You need a broad slide library.</strong> Mentimeter includes 23 slide types on
            Free and unlimited types on paid plans. AskOne focuses on live Q&amp;A, choice polls,
            ratings, word clouds and single-choice quizzes.
          </li>
          <li>
            <strong>You rely on a PowerPoint add-in or Microsoft Teams app.</strong> Mentimeter has
            native integrations for PowerPoint, Zoom and Teams. AskOne has Zoom and Google Meet apps,
            not a PowerPoint add-in or Microsoft Teams app.
          </li>
          <li>
            <strong>You run one free session for more than {freeCap} people and do not need post-session data.</strong>{" "}
            A Mentimeter free account created after 4 November 2026 allows unlimited live
            participants, even though results are restricted afterwards.
          </li>
        </ul>
      </ReadingText>

      <ReadingText>
        <h2>Frequently asked questions</h2>

        <h3>Is Mentimeter really free, and how does its participant limit work?</h3>
        <p>
          Yes, Mentimeter has a permanent free plan, split by signup date since 4 November 2026.
          Accounts created after that date have no participant cap, but results after the session are
          limited until you upgrade. Accounts created before that date are capped at 50 participants
          per month across all sessions, with one 8-hour overflow per month.
        </p>

        <h3>Can I export poll and word cloud results for free without Mentimeter?</h3>
        <p>
          Yes. On AskOne&rsquo;s {FREE.planName} plan, closed organization rooms keep approved and
          answered questions readable in the room until deletion, the
          closed-room Report keeps the question and survey totals, and organization administrators
          can export the Q&amp;A and aggregate survey results as CSV. Mentimeter does not allow
          image, PDF or Excel export on Free.
        </p>

        <h3>Which free Mentimeter alternative includes Q&amp;A moderation?</h3>
        <p>
          AskOne includes human moderation, AI moderation and administrator and moderator roles on
          every plan, including {FREE.planName}, for up to {freeCap} participants per room.
          Mentimeter puts Q&amp;A moderation on Pro ({MENTIMETER_FACTS.proModerationPriceShort}).
        </p>

        <h3>What is a good Slido and Mentimeter alternative for live polling, word clouds and audience Q&amp;A?</h3>
        <p>
          AskOne combines ranked audience Q&amp;A, choice polls, {shortScale}- or {longScale}-point
          ratings, single-choice quizzes and live word clouds (up to {MAX_SURVEYS_PER_SESSION} surveys
          per session) in one room with one shareable link. {FREE.planName} rooms admit up to {freeCap}{" "}
          participants with no audience accounts, no monthly reset and free moderation.
        </p>

        <h3>Does AskOne work for classrooms, small colleges or live streams without attendee accounts?</h3>
        <p>
          Yes. Attendees, students or viewers open the room link or scan the QR code in any browser
          with no sign-up or app download. {FREE.planName} lets you run {FREE.activeRoomLimit} active{" "}
          {roomWord(FREE.activeRoomLimit)} at once, with up to {freeCap} participants in each.{" "}
          {PREMIUM.planName} supports up to {PREMIUM.activeRoomLimit} active {roomWord(PREMIUM.activeRoomLimit)}
          {" "}and {premiumCap} participants per room under one organization plan.
        </p>

        <h3>Does AskOne work in Google Meet, Zoom and Google Slides?</h3>
        <p>
          Yes. AskOne has native apps for Zoom and Google Meet (putting the live wall on Meet&rsquo;s
          main stage) and inserts a join slide in Google Slides ({SLIDES_FRESH_INSTALL_SHORT}).
          Mentimeter lists Zoom, PowerPoint and Teams integrations, puts Google Slides embeds on Pro,
          and does not list a Google Meet integration.
        </p>

        <h3>How much does AskOne {PREMIUM.planName} cost compared with Mentimeter Basic and Pro?</h3>
        <p>
          {MENTIMETER_FACTS.faqBasicAndPro} AskOne covers the whole organization under one{" "}
          {PREMIUM.planName} plan with up to {PREMIUM.activeRoomLimit} active{" "}
          {roomWord(PREMIUM.activeRoomLimit)}, up to {premiumCap} participants per room and custom
          branding. See <Link href="/pricing">AskOne pricing</Link> for current rates handled by
          Clerk.
        </p>

        <h2>Try AskOne free</h2>
        <p>
          Run a live poll, word cloud or moderated Q&amp;A in your next session, then export the
          results as CSV when it ends.
        </p>
      </ReadingText>
    </ProductPage>
  );
}
