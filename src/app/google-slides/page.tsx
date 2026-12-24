import { LanderSection } from "@/components/kit";
import { PairedShots, ReadingText } from "@/components/kit/Reading";
import { ProductShot } from "@/components/screens/ProductShot";
import { WorksWithPage } from "@/components/screens/WorksWithPage";
import { SLIDES_COPY, SLIDES_FRESH_INSTALL_CAVEAT } from "@/lib/google-slides-copy";
import { INTEGRATION_PAGES, integrationMetadata } from "@/lib/integration-pages";
import { ZOOM_LIFETIME_SENTENCE } from "@/lib/zoom-policy";

const integration = INTEGRATION_PAGES.slides;
const title = "Live Q&A for Google Slides";
const description = "Put a Q&A join slide in your deck. Your audience can scan its QR code to ask questions and vote from their phones.";

export const metadata = integrationMetadata(integration, title, description);

export default function GoogleSlidesPage() {
  return (
    <WorksWithPage
      integration={integration}
      title={title}
      description={description}
      hero={<ProductShot scene="slide" />}
      start={<>
        AskOne for Slides comes through the same Google Workspace Marketplace add-on as Meet.
        The setup guide links to the shared listing. {SLIDES_FRESH_INSTALL_CAVEAT} If AskOne appears in your Slides sidebar, open it and choose{" "}
        <strong>{SLIDES_COPY.start}</strong>. {SLIDES_COPY.noAccount} The same Google account
        uses the same AskOne workspace in Slides and Meet. {ZOOM_LIFETIME_SENTENCE}
      </>}
    >
      <ReadingText>
        <h2>Add a join slide to your deck</h2>
        <p>Choose <strong>{SLIDES_COPY.insert}</strong>. If Google asks for access to this presentation,
          grant it and choose the action again. AskOne adds a slide with your room’s code, link and QR code.
          You can update AskOne’s join slides to point to a new room for your next session.</p>
      </ReadingText>
      <LanderSection>
        <ReadingText>
          <h2>Keep the host controls open while you present</h2>
          <p>Before presenting, choose <strong>{SLIDES_COPY.admin}</strong> to open the host controls in a browser tab.
            The Slides sidebar closes during the slideshow. Choose <strong>{SLIDES_COPY.wall}</strong> before
            presenting if you also want a separate tab for the live question wall.</p>
        </ReadingText>
        <PairedShots><ProductShot scene="anonymous-host" /><ProductShot scene="join-wall" /></PairedShots>
      </LanderSection>
    </WorksWithPage>
  );
}
