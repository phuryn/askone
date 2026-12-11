import type { ReactNode } from "react";
import { Btn, Lander, LanderCta, LanderLede, LanderTitle } from "@/components/kit";
import { ButtonBlock, ProductHero, ReadingFlow } from "@/components/kit/Reading";
import { PublicLayout } from "./PublicLayout";

export type ProductLink = { href: string; label: string };

function PageLink({ href, label, primary }: ProductLink & { primary?: boolean }) {
  const external = !href.startsWith("/");
  return <Btn variant={primary ? "primary" : "ghost"} tap href={href} fullLoad={external || href.startsWith("/r/")}
    target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined}>
    {label}
  </Btn>;
}

export function ProductPage({ title, description, primary, supporting = [], hero, wideHero, children }: {
  title: string;
  description: string;
  primary: ProductLink;
  supporting?: ProductLink[];
  hero: ReactNode;
  wideHero?: boolean;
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
          </div>
          {hero}
        </ProductHero>
        <ReadingFlow>{children}</ReadingFlow>
        <ButtonBlock><PageLink {...primary} primary /></ButtonBlock>
      </Lander>
    </main>
  </PublicLayout>;
}
