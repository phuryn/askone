import { ACTIVE_ROOM_DEFINITION } from "@/lib/room-schedule";
import { LanderSection } from "@/components/kit";
import { ReadingText } from "@/components/kit/Reading";
import { ProductShot } from "@/components/screens/ProductShot";
import { WorksWithPage } from "@/components/screens/WorksWithPage";
import { ANONYMOUS_HOST_NO_ACCOUNT } from "@/lib/anonymous-host-copy";
import { INTEGRATION_PAGES, integrationMetadata } from "@/lib/integration-pages";
import { MARKETPLACE_LISTINGS } from "@/lib/marketplace";
import { FREE } from "@/lib/plan";
import { ZOOM_KEEP_ACTION, ZOOM_LIFETIME_SENTENCE } from "@/lib/zoom-policy";

const integration = INTEGRATION_PAGES.zoom;
const title = "Live Q&A and polls for Zoom";
const description = "Run a moderated Q&A from the AskOne panel in your Zoom meeting. Your audience asks and votes from the AskOne panel or from the room link.";

export const metadata = integrationMetadata(integration, title, description);

export default function ZoomPage() {
  return (
    <WorksWithPage
      integration={integration}
      title={title}
      description={description}
      hero={<ProductShot scene="meeting" />}
      primary={{ href: MARKETPLACE_LISTINGS.zoom.url, label: "Get AskOne for Zoom" }}
      start={<>
        Open AskOne from Apps in a Zoom meeting and choose <strong>Start Q&A</strong>. {ANONYMOUS_HOST_NO_ACCOUNT}
      </>}
    >
      <LanderSection>
        <ReadingText>
          <h2>Run Q&amp;A in the meeting</h2>
          <p>Share the room code or copy the <strong>Join link</strong> from the Zoom panel. Present the live wall
            to show the join QR code. AI reviews incoming questions. You can approve or hide waiting questions
            and launch polls from the panel.</p>
        </ReadingText>
        <ProductShot scene="zoom-wall" />
      </LanderSection>
      <LanderSection>
        <ReadingText>
          <h2>Free rooms and what you can keep</h2>
          <p>Start one room at a time from Zoom, with up to {FREE.participantCap.toLocaleString("en-US")} participants per room.{" "}
            {ZOOM_LIFETIME_SENTENCE} Choose <strong>{ZOOM_KEEP_ACTION}</strong>, then sign in or create an account
            and confirm the move to your AskOne organization. Your organization can have up to {FREE.activeRoomLimit} active rooms at a time on {FREE.planName}. {ACTIVE_ROOM_DEFINITION}</p>
        </ReadingText>
      </LanderSection>
    </WorksWithPage>
  );
}
