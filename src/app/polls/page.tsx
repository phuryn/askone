import type { Metadata } from "next";
import Link from "next/link";
import { LanderSection } from "@/components/kit";
import { PairedShots, ReadingText } from "@/components/kit/Reading";
import { ProductPage } from "@/components/screens/ProductPage";
import { SurveyShot } from "@/components/screens/SurveyShot";
import { apiCreateSurveyInput } from "@/lib/api-contract";
import { ORGANIZATION_CLOSED_RETENTION_DAYS } from "@/lib/organization-retention";

const title = "Polls, quizzes and word clouds";
const description = "Put a question to everyone in the room. People answer on their phones, and you decide when to share what they said.";
const [shortScale, longScale] = apiCreateSurveyInput.shape.scale.unwrap().options.map(option => option.value);

export const metadata: Metadata = { title, description, alternates: { canonical: "/polls" } };

export default function PollsPage() {
  return <ProductPage title={title} description={description}
    primary={{ href: "/sign-up", label: "Start free" }}
    supporting={[{ href: "/docs/publish-a-survey", label: "Publish a survey" }]}
    hero={<SurveyShot kind="poll" />}>
    <LanderSection>
      <ReadingText>
        <h2>Choose how the room answers</h2>
        <ul>
          <li><strong>Choice poll.</strong> Let each person pick one answer or several.</li>
          <li><strong>Rating.</strong> Ask for a score on a {shortScale}- or {longScale}-point scale.</li>
          <li><strong>Word cloud.</strong> Collect short written responses and see the most common words and phrases grow.</li>
          <li><strong>Quiz.</strong> Set one correct answer in a single-choice poll. Share the results after closing to show the answer.</li>
        </ul>
      </ReadingText>
      <PairedShots><SurveyShot kind="rating" /><SurveyShot kind="cloud" /></PairedShots>
    </LanderSection>

    <LanderSection>
      <ReadingText>
        <h2>Share results when you’re ready</h2>
        <p>Run several surveys live in one room, alongside Q&amp;A. When results are shared, people who have answered a live poll, quiz or rating can see its totals on their phones. Shared word clouds grow live on both phones and the wall.</p>
        <p>When no survey is live, the most recently closed set can show its shared results on phones and on the wall.</p>
      </ReadingText>
      <PairedShots><SurveyShot kind="quiz" /><SurveyShot kind="quiz" wall /></PairedShots>
    </LanderSection>

    <ReadingText>
      <h2>Results and export</h2>
      <p>The closed room’s Report gives members the survey counts, including results kept private from the audience. Organization administrators can export the aggregate results as CSV. A closed room is deleted after {ORGANIZATION_CLOSED_RETENTION_DAYS} days, so export what you want to keep.</p>
      <p><Link href="/docs/survey-results">Guide to viewing and exporting survey results</Link></p>
    </ReadingText>
  </ProductPage>;
}
