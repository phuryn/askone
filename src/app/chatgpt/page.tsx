import Link from "next/link";
import { LanderSection } from "@/components/kit";
import { PairedShots, ReadingText } from "@/components/kit/Reading";
import { ProductShot } from "@/components/screens/ProductShot";
import { WorksWithPage } from "@/components/screens/WorksWithPage";
import { ANONYMOUS_HOST_NO_ACCOUNT } from "@/lib/anonymous-host-copy";
import { INTEGRATION_PAGES, integrationMetadata } from "@/lib/integration-pages";
import { MARKETPLACE_LISTINGS } from "@/lib/marketplace";
import { ZOOM_LIFETIME_SENTENCE } from "@/lib/zoom-policy";

const integration = INTEGRATION_PAGES.chatgpt;
const title = "Live Q&A and polls from ChatGPT";
const description = "Ask ChatGPT to open an audience Q&A room or run a live poll with the AskOne plugin. Share the room link with your audience.";

export const metadata = integrationMetadata(integration, title, description);

export default function ChatGPTPage() {
  return (
    <WorksWithPage
      integration={integration}
      title={title}
      description={description}
      hero={<PairedShots><ProductShot scene="chat" /><ProductShot scene="phone" /></PairedShots>}
      primary={{ href: MARKETPLACE_LISTINGS.chatgpt.url, label: "Get AskOne for ChatGPT" }}
      start={<>
        Install the AskOne plugin in ChatGPT and try asking, <strong>“Open a Q&A room with AskOne.”</strong>{" "}
        {ANONYMOUS_HOST_NO_ACCOUNT} Using Claude? <Link href={INTEGRATION_PAGES.claude.href}>Get AskOne for Claude</Link>.
      </>}
    >
      <LanderSection>
        <ReadingText>
          <h2>Share the room and run the session</h2>
          <p>The plugin returns an audience link for phones and a projector link for the big screen.
            AI reviews incoming questions. Ask for the host controls when you want to review waiting
            questions in a browser.</p>
        </ReadingText>
        <ProductShot scene="join-wall" />
      </LanderSection>
      <ReadingText>
        <h2>Read back what the room said</h2>
        <p>Ask ChatGPT to summarize the poll results or draft a FAQ from the room’s questions.
          The plugin’s rooms belong to an anonymous AskOne workspace. {ZOOM_LIFETIME_SENTENCE}{" "}
          To keep your rooms, open the host controls in a browser.</p>
      </ReadingText>
    </WorksWithPage>
  );
}
