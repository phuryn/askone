import type { ReactNode } from "react";
import { Btn, Lander, LanderCta, LanderFine, LanderLede, LanderTitle } from "@/components/kit";
import { ButtonBlock, ProductHero, ReadingFlow } from "@/components/kit/Reading";
import { PublicLayout } from "./PublicLayout";
import { PublicSignupButton } from "@/components/kit/PublicSignupButton";
import { LEAN_COFFEE } from "@/lib/room-discussion";

export type ProductLink = { href: string; label: string };

function PageLink({ href, label, primary }: ProductLink & { primary?: boolean }) {
  if (href === "/sign-up" || href === LEAN_COFFEE.href) {
    return <PublicSignupButton variant={primary ? "primary" : "ghost"} tap href={href} fullLoad={href === LEAN_COFFEE.href}>{label}</PublicSignupButton>;
  }
  const external = !href.startsWith("/");
  return <Btn variant={primary ? "primary" : "ghost"} tap href={href} fullLoad={external || href.startsWith("/r/") || href.startsWith("/rooms?")}
    target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined}>
    {label}
  </Btn>;
}

export function ProductPage({ title, description, primary, supporting = [], hero, wideHero, heroNote, closingSupporting = [], closingNote, children }: {
  title: string;
  description: string;
  primary: ProductLink;
  supporting?: ProductLink[];
  hero: ReactNode;
  wideHero?: boolean;
  heroNote?: ReactNode;
  closingSupporting?: ProductLink[];
  closingNote?: ReactNode;
  children: ReactNode;
}) {
  return <PublicLayout>
    <main>
      <Lander>
        <ProductHero wide={wideHero}>
          <div>
            <LanderTitle>{title}</LanderTitle>
            <LanderLede>{description}</LanderLede>
            <LanderCta>
              <PageLink {...primary} primary />
              {supporting.map(link => <PageLink key={link.href} {...link} />)}
            </LanderCta>
            {heroNote && <LanderFine>{heroNote}</LanderFine>}
          </div>
          {hero}
        </ProductHero>
        <ReadingFlow>{children}</ReadingFlow>
        <ButtonBlock>
          <PageLink {...primary} primary />
          {closingSupporting.map(link => <PageLink key={link.href} {...link} />)}
        </ButtonBlock>
        {closingNote && <LanderFine>{closingNote}</LanderFine>}
      </Lander>
    </main>
  </PublicLayout>;
}
