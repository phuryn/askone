import type { Metadata } from "next";
import { LanderHead, LanderSection } from "@/components/kit";
import { GuideCard, GuideCards, PairedShots, PullLine, ReadingText } from "@/components/kit/Reading";
import { ParticipantLimitOnUpgrade } from "@/components/screens/PlanQuestions";
import { ProductPage } from "@/components/screens/ProductPage";
import { ProductShot } from "@/components/screens/ProductShot";
import { docsEntry } from "@/lib/docs";
import { MAX_QUESTION } from "@/lib/limits";
import { FREE, PREMIUM } from "@/lib/plan";
import { ROOM_RETENTION } from "@/lib/organization-retention";

const title = "Live Q&A";
const description = "Collect questions from your audience, let people vote for what they want answered, and put the live queue on a separate wall.";
const openingGuide = docsEntry("/docs/open-a-room");

export const metadata: Metadata = { title, description, alternates: { canonical: "/live-qa" } };

export default function LiveQaPage() {
  return <ProductPage title={title} description={description}
    primary={{ href: "/sign-up", label: "Start free" }}
    supporting={[{ href: openingGuide.href, label: openingGuide.title }]}
    hero={<ProductShot scene="phone" />}>
    <ReadingText>
      <h2>Give everyone a way to ask</h2>
      <p>Share a join link or QR code at a talk, webinar or workshop. The audience opens it in a browser with no account. People can ask questions up to {MAX_QUESTION} characters long and upvote questions they want you to answer. They can take a vote back.</p>
      <p>
        Each room admits up to {FREE.participantCap.toLocaleString("en-US")} participants on{" "}
        {FREE.planName} and {PREMIUM.participantCap.toLocaleString("en-US")} on {PREMIUM.planName}.{" "}
        <ParticipantLimitOnUpgrade />
      </p>
    </ReadingText>

    <PullLine>Votes bring the questions your audience wants answered to the top.</PullLine>

    <LanderSection>
      <ReadingText>
        <h2>Run it from the console. Share it on the wall.</h2>
        <p>In the console, the host or a moderator can approve or reject waiting questions, pin a question to take next, and mark it answered. The separate projector view shows the join code and QR alongside questions the audience can already see. Share that tab in a call or put it on the screen behind you.</p>
      </ReadingText>
      <PairedShots><ProductShot scene="window" /><ProductShot scene="join-wall" /></PairedShots>
    </LanderSection>

    <LanderSection>
      <ReadingText>
        <h2>Pick up the questions after the session</h2>
        <p>When an administrator closes the room, asking and voting stop. People with the link can still read approved and answered questions until the room is deleted. {ROOM_RETENTION} Members can see participation and question totals in the closed room’s Report, and administrators can export the Q&amp;A as CSV.</p>
      </ReadingText>
      <ProductShot scene="report" />
    </LanderSection>

    <LanderSection>
      <LanderHead>Guides for your session</LanderHead>
      <GuideCards>
        {[openingGuide, docsEntry("/docs/invite-participants"), docsEntry("/docs/answers-by-email"), docsEntry("/docs/close-a-room")].map(guide =>
          <GuideCard key={guide.href} {...guide} />,
        )}
      </GuideCards>
    </LanderSection>
  </ProductPage>;
}
