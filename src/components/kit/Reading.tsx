import Link from "next/link";
import { BookOpen } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "./Icon";

export function ProductHero({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return <div className={wide ? "product-hero product-hero--wide" : "product-hero"}>{children}</div>;
}

export function ReadingFlow({ as: Tag = "div", children }: { as?: "div" | "main"; children: ReactNode }) {
  return <Tag className="reading">{children}</Tag>;
}

/** Reading text and pictures are siblings so prose rules never paint the kit inside a shot. */
export function ReadingText({ children }: { children: ReactNode }) {
  return <div className="prose prose--reading">{children}</div>;
}

export function PairedShots({ children }: { children: ReactNode }) {
  return <div className="compare compare--shots">{children}</div>;
}

export type GuideSection = { id: string; title: string };

export function GuideSteps({ children }: { children: ReactNode }) {
  return <ol className="guide-steps" role="list">{children}</ol>;
}

export function GuideStep({ id, title, shot, children }: GuideSection & { shot?: ReactNode; children: ReactNode }) {
  return <li className="guide-step">
    <ReadingText><h2 id={id}>{title}</h2>{children}</ReadingText>
    {shot}
  </li>;
}

export function ReadingCallout({ kind, children }: { kind: "Tip" | "Note" | "Premium"; children: ReactNode }) {
  return <aside className="reading-callout" aria-label={kind}>
    <span>{kind}</span>
    <div>{children}</div>
  </aside>;
}

export function PullLine({ children }: { children: ReactNode }) {
  return <p className="reading-pull">{children}</p>;
}

export function ButtonBlock({ children }: { children: ReactNode }) {
  return <div className="reading-actions">{children}</div>;
}

export function GuideCard({ href, title, summary }: { href: string; title: string; summary: string }) {
  return <Link href={href} className="guide-card">
    <Icon glyph={BookOpen} />
    <span><span className="guide-card__title">{title}</span><span className="guide-card__summary">{summary}</span></span>
  </Link>;
}

export function GuideCards({ children }: { children: ReactNode }) {
  return <div className="guide-cards">{children}</div>;
}
