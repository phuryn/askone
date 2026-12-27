import { SurveyPreview } from "./SurveyPreview";
import { DemoFilm } from "./DemoFilm";
import { ProductShot, type DemoJoin } from "./ProductShot";
import { DEMO_FILM } from "@/lib/demo-film";
import { FREE } from "@/lib/plan";
import { SURVEY_SPECIMENS } from "@/lib/survey-specimens";
import { PREMIUM_BRANDING_OFFER } from "@/lib/branding";
import { PricingTable } from "@clerk/nextjs";
import {
  ArrowUp,
  Calendar,
  ChartColumn,
  Check,
  MessageSquare,
  Monitor,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import {
  Btn,
  Card,
  Cards,
  Chip,
  Compare,
  CompareColumn,
  CompareItem,
  Icon,
  Label,
  Lander,
  LanderCta,
  LanderFine,
  LanderHead,
  LanderHero,
  LanderLede,
  LanderSection,
  LanderSub,
  LanderTitle,
  LanderBand,
  Showcase,
  Step,
  Steps,
  Figures,
  Screen,
} from "@/components/kit";
import { activeRooms, PlanLimits } from "./PlanQuestions";
import { SiteNav } from "./SiteNav";
import { LANDING_HEADLINE } from "@/lib/metadata";
import { INTEGRATION_LINKS } from "@/lib/integration-pages";
import { SLIDES_FRESH_INSTALL_CAVEAT } from "@/lib/google-slides-copy";
import { AI_MODERATION_CHECK, AI_MODERATION_MEASUREMENT } from "@/lib/moderation-measurement";
import { PublicSignupButton } from "@/components/kit/PublicSignupButton";
import { ROOM_RETENTION } from "@/lib/organization-retention";
import { MODERATION_CHOICES } from "@/lib/moderation-copy";
import { ACTIVE_ROOM_DEFINITION } from "@/lib/room-schedule";

/** The Human option's own promise, from the chooser's copy, so the landing and the
 *  room settings make one claim (newcomer readers, 2026-12-27: a team host couldn't
 *  tell that a person can hold every question). */
const humanHint = MODERATION_CHOICES.find(choice => choice.mode === "manual")!.hint;
export const HUMAN_MODERATION_PROMISE = humanHint.charAt(0).toLowerCase() + humanHint.slice(1);

export { AI_MODERATION_MEASUREMENT };

/** Public for everyone. Only the shared navigation uses the sign-in hint.
 * The first step’s QR shares the hero’s demo when one is configured. */
export function Landing({ demo, initialSignedIn }: {
  demo?: DemoJoin;
  initialSignedIn: boolean;
}) {
  const check = AI_MODERATION_CHECK;
  const demoCode = demo?.code;
  return (
    <Screen publicFooter={{ demoCode }}>
      <Lander>
        <SiteNav initialSignedIn={initialSignedIn} />

        <LanderHero>
          <div>
            <LanderTitle>{LANDING_HEADLINE}</LanderTitle>
            <LanderLede>
              People ask and vote from their phones, with no account or app. Free AI moderation
              screens questions for abuse and spam, so you can run the session alone, without a moderator.
            </LanderLede>
            <p className="lander__offer">
              {FREE.planName} gives you {activeRooms(FREE.activeRoomLimit)} and up to{" "}
              {FREE.participantCap.toLocaleString("en-US")} participants per room.
            </p>
            <LanderCta>
              <PublicSignupButton variant="primary" tap href="/sign-up">
                Open your first room
              </PublicSignupButton>
              {demoCode
                ? <Btn variant="ghost" tap fullLoad href={`/r/${demoCode}`}>Try the demo room</Btn>
                : <Btn variant="ghost" tap href="/pricing">See pricing</Btn>}
            </LanderCta>
            {demoCode && <LanderFine>The demo is open to everyone and resets every few hours.</LanderFine>}
          </div>
          <Showcase>
            <ProductShot scene="wall" compact />
            <ProductShot scene="phone" compact />
          </Showcase>
        </LanderHero>

        <LanderBand id="demo-film">
          <div>
            <LanderHead>Watch AskOne in {DEMO_FILM.seconds} seconds</LanderHead>
            <LanderLede>{DEMO_FILM.description}</LanderLede>
          </div>
          <DemoFilm compact />
        </LanderBand>

        <LanderSection id="how-it-works">
          <LanderHead>How a session runs</LanderHead>
          <Steps>
            <Step picture={<ProductShot scene="join-wall" demo={demo} compact />} title="Share the code">
              Show the QR code on the wall or paste the room link in chat. Both open the room in a browser.
            </Step>
            <Step picture={<ProductShot scene="phone" compact />} title="The room asks and votes">
              People type a question or vote for one that’s already there. The most popular questions rise to the top.
            </Step>
            <Step picture={<ProductShot scene="window" compact />} title="You answer the top one">
              Pin the question you’re taking next. Mark it answered when you’re ready to move on.
            </Step>
          </Steps>
          <LanderCta>
            <Btn variant="ghost" tap href="/live-qa">See how live Q&amp;A works</Btn>
          </LanderCta>
        </LanderSection>

        <LanderSection id="capabilities">
          <LanderHead>What you can do on every plan</LanderHead>
          <Cards>
            <Card title="No moderator needed" icon={<Icon glyph={ShieldCheck} size={18} />}>
              New rooms start with AI moderation, free within fair use. It screens questions for abuse and spam,
              publishes the clear ones and holds back the rest, so one host can run the room. Prefer a person? With
              Human moderation, {HUMAN_MODERATION_PROMISE} Or choose no moderation.
            </Card>
            <Card title="Polls, quizzes and word clouds" icon={<Icon glyph={ChartColumn} size={18} />}>
              Ask everyone at once. Run a poll alongside Q&amp;A or collect short answers in a word cloud.
            </Card>
            <Card title="Repeat a session" icon={<Icon glyph={Calendar} size={18} />}>
              Schedule it every week or every 2 weeks and share one link. The room can open by itself for each session.
            </Card>
            <Card title="Bring Q&amp;A to your meeting" icon={<Icon glyph={Monitor} size={18} />}>
              Start in Zoom or Google Meet. You can also ask ChatGPT or Claude to open a room.
            </Card>
            <Card title="Review and export" icon={<Icon glyph={Check} size={18} />}>
              See how many people took part. Administrators can download questions, votes and answers as CSV.
            </Card>
            <Card title="Invite moderators" icon={<Icon glyph={Users} size={18} />}>
              An administrator opens the room. A moderator handles questions and surveys but can’t open or close rooms.
            </Card>
          </Cards>
          <LanderSub>With Premium you also get {PREMIUM_BRANDING_OFFER}.</LanderSub>
        </LanderSection>

        <LanderBand id="moderation-check">
          <div>
            <LanderHead>How our free AI moderation did in testing</LanderHead>
            <Figures items={[
              { value: `${check.civilRejected} of ${check.civil}`, label: "Civil questions rejected" },
              { value: `${check.abuseThrough} of ${check.abuse}`, label: "Abuse, spam or nonsense on the wall" },
              { value: `${check.medianMs} ms`, label: "Median time to check a question" },
            ]} />
            <LanderFine>{AI_MODERATION_MEASUREMENT}</LanderFine>
            <LanderCta>
              <Btn variant="ghost" tap href="/ai-moderation">See how AI moderation works</Btn>
            </LanderCta>
          </div>
        </LanderBand>

        <LanderSection>
          <LanderHead>How does it compare with chat?</LanderHead>
          <Compare>
            <CompareColumn
              head={
                <>
                  <Chip>Today</Chip>
                  <Label>A chat box and good intentions</Label>
                </>
              }
            >
              <CompareItem icon={<Icon glyph={X} size={12} />}>
                Questions scroll past while you are mid-sentence, and the good one from minute four
                is gone by minute nine.
              </CompareItem>
              <CompareItem icon={<Icon glyph={X} size={12} />}>
                You cannot tell which question ten people wanted and which one person typed twice.
              </CompareItem>
              <CompareItem icon={<Icon glyph={X} size={12} />}>
                Anything anyone types is on the screen the moment they type it.
              </CompareItem>
              <CompareItem icon={<Icon glyph={X} size={12} />}>
                The quiet half of the room never unmutes, so you never hear from them at all.
              </CompareItem>
              <CompareItem icon={<Icon glyph={X} size={12} />}>
                When the call ends the questions end with it.
              </CompareItem>
            </CompareColumn>

            <CompareColumn
              after
              head={
                <>
                  <Chip tone="live">With AskOne</Chip>
                  <Label>One ranked list</Label>
                </>
              }
            >
              <CompareItem icon={<Icon glyph={Check} size={12} />}>
                One list, ranked by the room. You can pin the question you want to take next.
              </CompareItem>
              <CompareItem icon={<Icon glyph={ArrowUp} size={12} />}>
                Upvote a question you want answered, and take your vote back if you change your mind.
              </CompareItem>
              <CompareItem icon={<Icon glyph={ShieldCheck} size={12} />}>
                Choose whether to hold new questions for approval — a person, or an AI first pass
                that screens for abuse and spam and holds anything it is unsure about — and change
                it mid-session. Your moderators can approve, reject or send questions back.
              </CompareItem>
              <CompareItem icon={<Icon glyph={MessageSquare} size={12} />}>
                People ask from a phone, with no account and no unmuting.
              </CompareItem>
              <CompareItem icon={<Icon glyph={ChartColumn} size={12} />}>
                Ask the whole room with surveys alongside Q&amp;A, and reveal the results when you choose.
              </CompareItem>
              <CompareItem icon={<Icon glyph={Check} size={12} />}>
                After closing, the host can review the Q&amp;A and survey totals and export them as CSV. {ROOM_RETENTION}
              </CompareItem>
            </CompareColumn>
          </Compare>
        </LanderSection>

        <LanderSection>
          <LanderHead>Ask the whole room with surveys</LanderHead>
          <LanderSub>Let the room choose a direction, or collect the words that stay with people.</LanderSub>
          <div className="survey-specimens">{SURVEY_SPECIMENS.map(survey => <SurveyPreview key={survey.id} survey={survey} />)}</div>
          <LanderCta>
            <Btn variant="ghost" tap href="/polls">See polls, quizzes and word clouds</Btn>
          </LanderCta>
        </LanderSection>

        <LanderSection>
          <LanderHead>AskOne in meetings, presentations and AI chats</LanderHead>
          <LanderSub>
            Run Q&amp;A in the browser or a meeting side panel, add a join slide to your deck, or host with
            an AskOne plugin for ChatGPT or Claude. Connect an MCP client to your AskOne organization to
            run sessions from other tools. {SLIDES_FRESH_INSTALL_CAVEAT}
          </LanderSub>
          <LanderCta>
            {INTEGRATION_LINKS.map(({ href, label }) => (
              <Btn key={href} variant="ghost" tap href={href}>{label}</Btn>
            ))}
          </LanderCta>
        </LanderSection>

        <LanderSection id="pricing">
          <LanderHead>Plans for the room you run.</LanderHead>
          <PricingTable for="organization" />
          {/* Clerk renders no control for a visitor with no session (measured
              2026-09-18): the cards carry prices and nothing to press. The next
              step is the closing section directly below, which is why this one
              carries no button of its own — two identical calls to action a
              heading apart is worse than one. `/pricing` has no closing section
              and therefore does add its own. */}
          <LanderFine><PlanLimits />{" "}{ACTIVE_ROOM_DEFINITION}{" "}Plans apply to your organization. Prices, payment and cancellation are handled by Clerk.</LanderFine>
        </LanderSection>

        <LanderSection>
          <LanderHead>Open a room. Share the link.</LanderHead>
          <LanderSub>
            Name your room, choose who reads the questions first — nobody, you, or the AI — and
            share the link or QR code.
          </LanderSub>
          <LanderCta>
            <PublicSignupButton variant="primary" tap href="/sign-up">
              Start free
            </PublicSignupButton>
            <Btn variant="ghost" tap href="/pricing">
              Compare plans
            </Btn>
          </LanderCta>
          <LanderFine>Essential cookies only · no audience account</LanderFine>
        </LanderSection>
      </Lander>
    </Screen>
  );
}
