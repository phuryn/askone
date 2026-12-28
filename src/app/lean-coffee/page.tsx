import type { Metadata } from "next";
import { Card, Cards, LanderHead, LanderSection } from "@/components/kit";
import { GuideCard, GuideCards, PairedShots, ReadingText } from "@/components/kit/Reading";
import { ProductPage } from "@/components/screens/ProductPage";
import { ProductShot } from "@/components/screens/ProductShot";
import { demoRoomCode } from "@/lib/demo-config";
import { docsEntry } from "@/lib/docs";
import { FREE } from "@/lib/plan";
import { LEAN_COFFEE } from "@/lib/room-discussion";
import { ACTIVE_ROOM_DEFINITION } from "@/lib/room-schedule";

const title = "Run Lean Coffee from everyone's phone";
const description = "People add topics from their phones, spend 3 votes each, and talk through the top topic with a timer. When time's up, the room votes to keep going or move on. Free, with no accounts for participants.";

export const metadata: Metadata = { title, description, alternates: { canonical: "/lean-coffee" } };

const steps = [
  ["Add topics", "Scan the room’s QR code or open the link. Type a topic and tap Ask. No account or app needed."],
  ["Vote", "Each person can vote for up to 3 topics. The list ranks itself as people vote. A topic the host pins goes above the votes."],
  ["Talk, with a timer", "Start with 5 or 8 minutes on the top topic. The wall counts down, and phones show the minutes left beside it."],
  ["Keep going or move on", "When time’s up, people vote under that topic, on a phone or laptop, to keep going or move on. The host can add half the time again, rounded up (3 more minutes after 5), or mark the topic answered and take the next one."],
];

const questions = [
  ["Do participants need an account?", "No. Only the host needs an AskOne account to open the room. Participants can ask and vote from their phones."],
  ["Is it free?", `Yes. Free includes voting and the timer for up to ${FREE.participantCap} people per room. You can have ${FREE.activeRoomLimit} active rooms at once. ${ACTIVE_ROOM_DEFINITION}`],
  ["How many votes does each person get?", "A Lean Coffee room starts with 3 each. Tap a vote again to take it back. When a question is answered, you get that vote back."],
  ["Can we run it in Zoom or Google Meet?", "Yes. Open the room from your AskOne account and run the timer from the room’s page. People add topics and vote in the AskOne panel inside the meeting, or on their phones."],
  ["What happens to topics we didn't reach?", "For a repeating room, turn on Carry over unanswered questions under Next session. Open topics keep their votes, which count toward each person’s limit. Leave it off to start fresh and read past topics under Earlier."],
];

const guides = ["/docs/open-a-room", "/docs/invite-participants", "/docs/moderation", "/docs/close-a-room",
  "/docs/zoom", "/docs/meet"] as const;

export default function LeanCoffeePage() {
  const code = demoRoomCode();
  const demo = code ? [{ href: `/r/${code}`, label: "Try the demo room" }] : [];
  return <ProductPage title={title} description={description}
    primary={{ href: LEAN_COFFEE.href, label: "Start a Lean Coffee room" }}
    supporting={demo} closingSupporting={demo} hero={<ProductShot scene="topic" />}>
    <LanderSection>
      <LanderHead>How to run a Lean Coffee</LanderHead>
      <Cards columns={2}>{steps.map(([name, text], i) =>
        <Card key={name} title={`${i + 1}. ${name}`}>{text}</Card>)}</Cards>
      <PairedShots><ProductShot scene="start-topic" /><ProductShot scene="topic-vote" /></PairedShots>
    </LanderSection>
    <ReadingText>
      <h2>Same link every week</h2>
      <p>Under Next session, set the room to repeat weekly or every 2 weeks. Share the link once.
        You can carry over the topics you didn’t reach, with their votes.</p>
      <h2>In the room or on a call</h2>
      <p>Put the queue and countdown on a projector. In Zoom or Google Meet, people can add topics
        and vote in the audience panel.</p>
    </ReadingText>
    <LanderSection>
      <LanderHead>Guides for your session</LanderHead>
      <GuideCards>{guides.map(href => <GuideCard key={href} {...docsEntry(href)} />)}</GuideCards>
    </LanderSection>
    <LanderSection>
      <LanderHead>Questions about Lean Coffee</LanderHead>
      <Cards columns={2}>{questions.map(([name, text]) => <Card key={name} title={name}>{text}</Card>)}</Cards>
    </LanderSection>
  </ProductPage>;
}
