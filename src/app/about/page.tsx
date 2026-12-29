import { ACTIVE_ROOM_DEFINITION } from "@/lib/room-schedule";
import type { Metadata } from "next";
import { Fragment } from "react";
import Link from "next/link";
import { LanderSection, ProseBox } from "@/components/kit";
import { ReadingText } from "@/components/kit/Reading";
import { ProductPage } from "@/components/screens/ProductPage";
import { ProductShot } from "@/components/screens/ProductShot";
import { apiCreateSurveyInput } from "@/lib/api-contract";
import { PREMIUM_BRANDING_OFFER } from "@/lib/branding";
import { demoRoomCode } from "@/lib/demo-config";
import { SLIDES_FRESH_INSTALL_CAVEAT, SLIDES_FRESH_INSTALL_SHORT } from "@/lib/google-slides-copy";
import { ADDRESS_LINE, COMPANY } from "@/lib/legal";
import { MAX_QUESTION, MAX_SURVEYS_PER_SESSION } from "@/lib/limits";
import { MAX_MODERATION_CONTEXT } from "@/lib/limits";
import { AI_MODERATION_MEASUREMENT } from "@/lib/moderation-measurement";
import { ROOM_RETENTION } from "@/lib/organization-retention";
import { FREE, PREMIUM } from "@/lib/plan";
import { siteUrl } from "@/lib/site-url";
import { ISSUE_TRACKER_URL, STATUS_PAGE_URL } from "@/lib/status-page";
import { ABOUT_DESCRIPTION, aboutStructuredData, jsonLd, LISTING_PROFILES, PUBLIC_REPOSITORY, REVIEW_PROFILES } from "@/lib/structured-data";
import { ZOOM_LIFETIME_SENTENCE } from "@/lib/zoom-policy";

const [shortScale, longScale] = apiCreateSurveyInput.shape.scale.unwrap().options.map(option => option.value);

/** "A, B or C": each profile a new-tab link. */
function ProfileLinks({ profiles, last }: { profiles: readonly { name: string; href: string }[]; last: "or" | "and" }) {
  return profiles.map((profile, index) => (
    <Fragment key={profile.href}>
      {index === 0 ? "" : index === profiles.length - 1 ? ` ${last} ` : ", "}
      <a href={profile.href} target="_blank" rel="noopener noreferrer">{profile.name}</a>
    </Fragment>
  ));
}

const pageTitle = `About: Live Q&A and Polls by ${COMPANY.name}`;
const NEWSLETTER_URL = "https://www.productcompass.pm";

export const metadata: Metadata = {
  title: pageTitle,
  description: ABOUT_DESCRIPTION,
  alternates: { canonical: "/about" },
};

const roomWord = (count: number) => (count === 1 ? "room" : "rooms");

export default function AboutPage() {
  const contactEmail = process.env.NEXT_PUBLIC_LEGAL_CONTACT_EMAIL || "";
  const demoCode = demoRoomCode();
  const freeCap = FREE.participantCap.toLocaleString("en-US");
  const premiumCap = PREMIUM.participantCap.toLocaleString("en-US");
  const supporting = [
    { href: "/pricing", label: "See pricing" },
    ...(demoCode ? [{ href: `/r/${demoCode}`, label: "Try the live demo room" }] : []),
  ];
  const closingSupporting = demoCode ? [{ href: `/r/${demoCode}`, label: "Try the demo room" }] : [];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(aboutStructuredData(siteUrl(), contactEmail)) }}
      />
      <ProductPage
        title="About AskOne"
        description="AskOne is a live audience Q&A, polling, quiz and word cloud tool built for talks, webinars, workshops, company all-hands and cohort sessions. Audiences join from a phone or laptop browser with a link, code or QR code and no account."
        primary={{ href: "/sign-up", label: "Start free" }}
        supporting={supporting}
        closingSupporting={closingSupporting}
        hero={<ProductShot scene="phone" />}
      >
        <LanderSection>
          <ReadingText>
            <h2>What AskOne does</h2>
            <p>
              Every room combines a ranked <Link href="/live-qa">live Q&amp;A</Link> list (questions
              up to {MAX_QUESTION} characters) with up to {MAX_SURVEYS_PER_SESSION}{" "}
              <Link href="/polls">live surveys</Link> per session (choice polls, {shortScale}- or{" "}
              {longScale}-point ratings, word clouds and single-choice quizzes) and a separate
              projector wall for the room screen.
            </p>
            <p>
              In an organization&rsquo;s rooms, administrators choose how questions reach the audience
              and can change that setting mid-session: no moderation, an{" "}
              <Link href="/ai-moderation">AI first pass</Link> that screens for abuse and spam, or
              human approval by an administrator or moderator. Every plan includes moderation and
              administrator and moderator roles. A room started without an account, from Zoom, Google Meet
              or the other apps below, is always on AI moderation, and its host approves or hides
              the questions it holds for a person. {ACTIVE_ROOM_DEFINITION} {FREE.planName} supports{" "}
              {FREE.activeRoomLimit} active {roomWord(FREE.activeRoomLimit)} at a time and up to {freeCap}{" "}
              participants per room with no credit card or trial clock. {PREMIUM.planName} covers an
              entire organization with up to {PREMIUM.activeRoomLimit} active{" "}
              {roomWord(PREMIUM.activeRoomLimit)} at a time, up to {premiumCap} participants per room
              and <Link href="/custom-branding">custom branding</Link> ({PREMIUM_BRANDING_OFFER}).
            </p>
            <p>
              AskOne works in any browser, inside <Link href="/zoom">Zoom</Link>,{" "}
              <Link href="/google-meet">Google Meet</Link> and{" "}
              <Link href="/google-slides">Google Slides</Link> ({SLIDES_FRESH_INSTALL_SHORT}),
              through <Link href="/chatgpt">AskOne for ChatGPT</Link> and the{" "}
              <Link href="/claude">AskOne plugin for Claude</Link>, and via our{" "}
              <Link href="/mcp">hosted MCP server and REST API</Link>. Comparing tools? See{" "}
              <Link href="/slido-alternative">AskOne vs Slido</Link> and{" "}
              <Link href="/mentimeter-alternative">AskOne vs Mentimeter</Link>.
            </p>
          </ReadingText>
          <ProductShot scene="join-wall" />
        </LanderSection>

        <ReadingText>
          <h2>Who makes AskOne</h2>
          <p>
            AskOne is built and operated by <strong>{COMPANY.name}</strong>, a company registered in
            Poland:
          </p>
          <ProseBox>
            <p>
              <strong>{COMPANY.name}</strong>
              <br />
              {COMPANY.street}
              <br />
              {COMPANY.postcode} {COMPANY.city}, {COMPANY.country}
            </p>
          </ProseBox>
          <p>
            {COMPANY.name} is also the company behind <strong>The Product Compass</strong>. Pawel
            Huryn writes{" "}
            <a href={NEWSLETTER_URL} target="_blank" rel="noopener noreferrer">
              The Product Compass
            </a>
            , a newsletter on AI product management with 142,000 subscribers.
          </p>
          <p>
            When pages on The Product Compass compare live Q&amp;A tools and include AskOne, both
            properties belong to {COMPANY.name} We state that relationship openly on both sites.
          </p>
        </ReadingText>

        <ReadingText>
          <h2>Privacy, moderation and transparency</h2>
          <ul>
            <li>
              <strong>Essential cookies only.</strong> Participants can ask questions, upvote and answer
              surveys without an account. Following questions by email is optional and requires a free account.
            </li>
            <li>
              <strong>Minimal data sent to AI moderation.</strong> On the AI setting, only the
              question text, the room&rsquo;s name and up to {MAX_MODERATION_CONTEXT} characters of
              its description are sent to the model. No participant name, cookie or IP address goes
              with the question. Display names and new word-cloud answers are screened separately in
              every room with only the name or answer sent.
            </li>
            <li>
              <strong>Human control over held questions.</strong> The AI never deletes a question. In
              an organization&rsquo;s rooms, an administrator or moderator can review and approve
              whatever it held back, including if the AI is unavailable.
            </li>
            <li>
              <strong>Measured AI checks.</strong> {AI_MODERATION_MEASUREMENT}
            </li>
            <li>
              <strong>Room lifetimes.</strong> An organization room stays open until an
              administrator closes it. {ROOM_RETENTION} For anonymous rooms started without an account in Zoom, Google Meet,
              Google Slides ({SLIDES_FRESH_INSTALL_SHORT}) or ChatGPT: {ZOOM_LIFETIME_SENTENCE}
            </li>
            <li>
              <strong>Billing and policies.</strong> Plans apply to an organization; prices, payment
              and cancellation are handled by Clerk. Full details on what we store, for how long and
              your rights are in our <Link href="/privacy">Privacy Policy</Link> and{" "}
              <Link href="/terms">Terms of Use</Link>.
            </li>
          </ul>
        </ReadingText>

        <ReadingText>
          <h2>How to reach us</h2>
          <ul>
            <li>
              <strong>Direct contact:</strong>{" "}
              {contactEmail ? (
                <>
                  Write to <a href={`mailto:${contactEmail}`}>{contactEmail}</a>. If your message is
                  about a session, include the room&rsquo;s six-character code and where you use
                  AskOne (browser, Zoom, Google Meet, ChatGPT or Claude). You can also write to this
                  address to request access to, correction of or deletion of data we hold about you.
                </>
              ) : (
                <>
                  Write to {COMPANY.name}, {ADDRESS_LINE}. If your message is about a session,
                  include the room&rsquo;s six-character code and where you use AskOne (browser,
                  Zoom, Google Meet, ChatGPT or Claude). You can also write to this address to
                  request access to, correction of or deletion of data we hold about you.
                </>
              )}
            </li>
            <li>
              <strong>Bugs, feature requests and open source:</strong> Open an issue in our{" "}
              <a href={ISSUE_TRACKER_URL} target="_blank" rel="noopener noreferrer">
                public GitHub issue tracker
              </a>
              , or inspect the open-source <code>askone-mcp</code> server on{" "}
              <a href={PUBLIC_REPOSITORY} target="_blank" rel="noopener noreferrer">
                GitHub
              </a>
              . Leave out personal data in public issues.
            </li>
            <li>
              <strong>Service status:</strong> Check our automated{" "}
              <a href={STATUS_PAGE_URL} target="_blank" rel="noopener noreferrer">
                Status page
              </a>{" "}
              to see if AskOne is up.
            </li>
            <li>
              <strong>Reviews:</strong> Write a review of AskOne on <ProfileLinks profiles={REVIEW_PROFILES} last="or" />.
              {" "}AskOne is also listed on <ProfileLinks profiles={LISTING_PROFILES} last="and" />.
            </li>
            <li>
              <strong>Help and setup guides:</strong> Read the step-by-step{" "}
              <Link href="/docs">Guides</Link> or visit <Link href="/support">Support</Link>.
            </li>
          </ul>
        </ReadingText>

        <ReadingText>
          <h2>Frequently asked questions</h2>

          <h3>Is AskOne free to use?</h3>
          <p>
            Yes. AskOne has a permanent {FREE.planName} plan with no credit card and no trial clock.
            It includes {FREE.activeRoomLimit} active {roomWord(FREE.activeRoomLimit)} at a time, up to{" "}
            {freeCap} participants per room, live Q&amp;A, up to {MAX_SURVEYS_PER_SESSION} surveys per
            session (polls, quizzes, ratings and word clouds), the projector wall, AI and human
            moderation, administrator and moderator roles, and CSV export by administrators.
          </p>

          <h3>How much is the {PREMIUM.planName} plan?</h3>
          <p>
            One {PREMIUM.planName} plan covers your whole organization (nobody pays per presenter)
            and adds up to {PREMIUM.activeRoomLimit} active {roomWord(PREMIUM.activeRoomLimit)} at a time,
            up to {premiumCap} participants per room, {PREMIUM_BRANDING_OFFER}, and no AskOne
            invitations in rooms opened on {PREMIUM.planName}. See <Link href="/pricing">Pricing</Link> for current rates handled
            by Clerk.
          </p>

          <h3>Can people submit questions anonymously without an account?</h3>
          <p>
            Yes. Participants join with a link, code or QR code in their browser without creating an
            account. Display names are optional, so participants can leave the name blank and ask
            unnamed.
          </p>

          <h3>Does AskOne offer a free MCP server?</h3>
          <p>
            Yes. You can connect an MCP client to AskOne&rsquo;s hosted MCP server using OAuth or an
            organization API token, or use the open-source <code>askone-mcp</code> server on{" "}
            <a href={PUBLIC_REPOSITORY} target="_blank" rel="noopener noreferrer">
              GitHub
            </a>
            . It works on {FREE.planName} and {PREMIUM.planName} rooms within your plan&rsquo;s room
            limits. See <Link href="/mcp">MCP and API</Link>.
          </p>

          <h3>Who owns AskOne and how do I contact the team?</h3>
          <p>
            AskOne is made by {COMPANY.name} ({ADDRESS_LINE}), the company behind The Product
            Compass newsletter.{" "}
            {contactEmail ? (
              <>
                Reach us at <a href={`mailto:${contactEmail}`}>{contactEmail}</a>, or check{" "}
                <Link href="/support">Support</Link> for links to our public GitHub issue tracker
                and automated status page.
              </>
            ) : (
              <>
                Write to our Warsaw address above, or check <Link href="/support">Support</Link> for
                links to our public GitHub issue tracker and automated status page.
              </>
            )}
          </p>
        </ReadingText>
      </ProductPage>
    </>
  );
}
