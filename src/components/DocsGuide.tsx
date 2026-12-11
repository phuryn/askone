import type { ReactNode } from "react";
import Link from "next/link";
import { ProseMeta } from "@/components/kit";
import { ReadingFlow, ReadingText, type GuideSection } from "@/components/kit/Reading";
import { ADDRESS_LINE, COMPANY } from "@/lib/legal";
import { DOCS_INDEX, DOCS_UPDATED, nextDocsEntry, type DocsEntry } from "@/lib/docs";

const CONTACT_EMAIL = process.env.NEXT_PUBLIC_LEGAL_CONTACT_EMAIL || "";

type GuideDetails = {
  facts: { who: string; plan: string; audience: string };
  contents: readonly GuideSection[];
  product: { href: string; title: string };
};

export function DocsGuide({ entry, updated = DOCS_UPDATED, details, intro, lead, children }: {
  entry: DocsEntry;
  updated?: string;
  details: GuideDetails;
  intro?: ReactNode;
  lead?: ReactNode;
  children: ReactNode;
}) {
  const { facts, contents, product } = details;
  const next = nextDocsEntry(entry.href);
  return <ReadingFlow as="main">
    <ReadingText>
      <h1>{entry.title}</h1>
      <ProseMeta>Last updated {updated} &middot; <Link href={DOCS_INDEX.href}>All guides</Link></ProseMeta>
    </ReadingText>
    <dl className="guide-facts">
      <div><dt>Who</dt><dd>{facts.who}</dd></div>
      <div><dt>Plan</dt><dd>{facts.plan}</dd></div>
      <div><dt>Audience</dt><dd>{facts.audience}</dd></div>
    </dl>
    {intro && <ReadingText>{intro}</ReadingText>}
    {lead}
    <ReadingText>
      <nav className="guide-contents" aria-label="In this guide">
        <h2>In this guide</h2>
        {/* App Router needs its history entry to restore this guide after Next → Back. */}
        <ul>{contents.map(({ id, title }) => <li key={id}><Link href={`#${id}`} prefetch={false}>{title}</Link></li>)}</ul>
      </nav>
    </ReadingText>
    {children}
    <ReadingText><DocsSupport /></ReadingText>
    <nav className="guide-next" aria-label="Continue reading">
      <div><span>Next</span><Link href={next.href}>{next.title}</Link></div>
      <div><span>Product</span><Link href={product.href}>{product.title}</Link></div>
    </nav>
  </ReadingFlow>;
}

/** A reference section uses the reading measure and shares its title with the contents. */
export function DocsSection({ id, title, children }: GuideSection & { children: ReactNode }) {
  return <section id={id}>
    <ReadingText><h2>{title}</h2>{children}</ReadingText>
  </section>;
}

/** The closing section of every guide and of the index. Its postal line is
 *  what "the postal address under Support" points at, on pages that say so. */
export function DocsSupport() {
  return <>
    <h2>Support</h2>
    <p>
      For anything these guides do not answer, see <Link href="/support">Support</Link>: where to
      write, the service status, and the public issue tracker.
    </p>
    <p>
      {COMPANY.name}, {ADDRESS_LINE}
      {CONTACT_EMAIL ? (
        <>
          {" "}
          &mdash; <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </>
      ) : null}
      .
    </p>
  </>;
}
