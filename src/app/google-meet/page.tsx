import { LanderSection } from "@/components/kit";
import { ReadingText } from "@/components/kit/Reading";
import { ProductShot } from "@/components/screens/ProductShot";
import { WorksWithPage } from "@/components/screens/WorksWithPage";
import { ANONYMOUS_HOST_NO_ACCOUNT } from "@/lib/anonymous-host-copy";
import { MEET_PRESENT_WALL } from "@/lib/embed";
import { INTEGRATION_PAGES, integrationMetadata } from "@/lib/integration-pages";
import { MARKETPLACE_LISTINGS } from "@/lib/marketplace";
import { ZOOM_LIFETIME_SENTENCE } from "@/lib/zoom-policy";

const integration = INTEGRATION_PAGES.meet;
const title = "Live Q&A and polls for Google Meet";
const description = "Collect questions and run polls in a Google Meet call. Put the live question wall on Meet’s main stage.";

export const metadata = integrationMetadata(integration, title, description);

export default function GoogleMeetPage() {
  return (
    <WorksWithPage
      integration={integration}
      title={title}
      description={description}
      hero={<ProductShot scene="meet-stage" />}
      primary={{ href: MARKETPLACE_LISTINGS.meet.url, label: "Get AskOne for Google Meet" }}
      start={<>
        Open the AskOne add-on in your call. Sign in with Google, then choose <strong>Start Q&A</strong>.{" "}
        {ANONYMOUS_HOST_NO_ACCOUNT} {ZOOM_LIFETIME_SENTENCE}
      </>}
    >
      <LanderSection>
        <ReadingText>
          <h2>Run the session in the side panel</h2>
          <p>AI reviews incoming questions. Use the side panel to approve or hide waiting questions and
            launch polls. Choose <strong>{MEET_PRESENT_WALL}</strong> to put the wall on the main stage and keep the
            host controls beside it.</p>
        </ReadingText>
        <ProductShot scene="meet-host" />
      </LanderSection>
      <LanderSection>
        <ReadingText>
          <h2>Give everyone a way to ask</h2>
          <p>Attendees can join the activity or open the room link on their phones. They can ask questions,
            vote for the ones they want answered and respond to live polls without an AskOne account.</p>
        </ReadingText>
        <ProductShot scene="phone" />
      </LanderSection>
    </WorksWithPage>
  );
}
