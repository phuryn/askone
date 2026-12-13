import type { Metadata } from "next";
import Link from "next/link";
import { ProseMeta } from "@/components/kit";
import { DocsSupport } from "@/components/DocsGuide";
import { GuideCard, GuideCards, ReadingFlow, ReadingText } from "@/components/kit/Reading";
import { DOCS_GUIDES, DOCS_INDEX, DOCS_INTEGRATIONS } from "@/lib/docs";
import { INTEGRATION_PAGES } from "@/lib/integration-pages";
import { MARKETPLACE_LISTINGS } from "@/lib/marketplace";

export const metadata: Metadata = {
  title: DOCS_INDEX.title,
  alternates: { canonical: DOCS_INDEX.href },
  description: DOCS_INDEX.summary,
};

/** The documentation home, also reached at `/documentation` (a permanent
 *  redirect in `next.config.ts`). Every link below comes from `src/lib/docs.ts`,
 *  the same list the guides take their titles from and the sitemap reads. */
export default function DocsIndexPage() {
  return (
    <ReadingFlow as="main">
      <div className="guide-index-copy">
        <ReadingText>
          <h1>{DOCS_INDEX.title}</h1>
          <ProseMeta>Last updated {DOCS_INDEX.updated}</ProseMeta>

          <p>
            AskOne is live audience Q&amp;A and polling for talks, webinars, classes and meetings. Your
            audience joins from a link or QR code on their phones, with no account and no app, asks
            questions, upvotes the ones they want answered and answers your surveys.
          </p>
        </ReadingText>
      </div>
      <section className="guide-group" aria-labelledby="using-askone">
        <ReadingText><h2 id="using-askone">Using AskOne</h2></ReadingText>
        <GuideCards>
          {DOCS_GUIDES.map(guide => <GuideCard key={guide.href} {...guide} />)}
        </GuideCards>
      </section>

      <section className="guide-group" aria-labelledby="integrations-and-api">
        <ReadingText><h2 id="integrations-and-api">Integrations and API</h2></ReadingText>
        <GuideCards>
          {DOCS_INTEGRATIONS.map(item => <GuideCard key={item.href} {...item} />)}
        </GuideCards>
        <ReadingText>
          <p>
            Install AskOne in your meetings from the{" "}
            <a href={MARKETPLACE_LISTINGS.zoom.url}>{MARKETPLACE_LISTINGS.zoom.marketplace}</a> for Zoom, or the{" "}
            <a href={MARKETPLACE_LISTINGS.meet.url}>{MARKETPLACE_LISTINGS.meet.marketplace}</a> for Google Meet and Google Slides.
            Add AskOne to ChatGPT from the{" "}
            <a href={MARKETPLACE_LISTINGS.chatgpt.url}>{MARKETPLACE_LISTINGS.chatgpt.marketplace}</a>, or get the{" "}
            <Link href={INTEGRATION_PAGES.claude.href}>AskOne plugin for Claude</Link>.
          </p>
        </ReadingText>
      </section>

      <div className="guide-index-copy"><ReadingText><DocsSupport /></ReadingText></div>
    </ReadingFlow>
  );
}
