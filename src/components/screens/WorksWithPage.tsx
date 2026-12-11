import type { ReactNode } from "react";
import { ReadingText } from "@/components/kit/Reading";
import type { IntegrationPage } from "@/lib/integration-pages";
import { ProductPage, type ProductLink } from "./ProductPage";

export function WorksWithPage({ integration, title, description, primary, listings = [], supportingLinks = [], hero, start, children }: {
  integration: IntegrationPage;
  title: string;
  description: string;
  primary?: ProductLink;
  /** Further directory listings, shown beside the primary action and before the setup guide. */
  listings?: ProductLink[];
  supportingLinks?: ProductLink[];
  hero: ReactNode;
  start: ReactNode;
  children: ReactNode;
}) {
  const setup = { href: integration.guide, label: "Read the setup guide" };
  return <ProductPage title={title} description={description} primary={primary ?? setup}
    supporting={primary ? [...listings, setup, ...supportingLinks] : [...listings, ...supportingLinks]}
    hero={hero} wideHero>
    <ReadingText><h2>Get started</h2><p>{start}</p></ReadingText>
    {children}
  </ProductPage>;
}
