import type { ReactNode } from "react";
import Link from "next/link";
import { LogoLink } from "./LogoLink";
import { ArrowLeft } from "lucide-react";
import { Cluster, Lamp } from "./primitives";
import { Icon } from "./Icon";
import { ThemeSwitch } from "@/components/ThemeSwitch";

/** `.bar` — the instrument bar at the top of a member screen.
 *
 *  `account` is the slot the avatar sits in: Clerk's `<UserButton />`, which
 *  brings the person's own name and picture with it, so we never copy either
 *  into our database (`AGENTS.md § 1.5`). */
export function Bar({ live, plan, account }: {
  live: boolean;
  plan: string;
  account: ReactNode;
}) {
  return (
    <header className="bar">
      <div className="bar__mark">
        {/* The lamp is the logo's dot, so it is inside the way home too. */}
        <LogoLink className="bar__home" href="/rooms"><Lamp state={live ? "live" : "off"} />AskOne</LogoLink>
      </div>
      <Cluster gap="var(--s-6)">
        {/* Clerk's switcher in account supplies the current organization's
            name. A second label here only repeated a workspace type. */}
        <span className="bar__tag">{plan}</span>
        <ThemeSwitch />
        {account}
      </Cluster>
    </header>
  );
}

/** `.page` — the member screen's content column. */
export function Page({ narrow, children }: { narrow?: boolean; children: ReactNode }) {
  return <main className={narrow ? "page page--narrow" : "page"}>{children}</main>;
}

/** Navigation out of a detail screen, before its title and room actions. */
export function PageBack({ href, children }: { href: string; children: ReactNode }) {
  return <Link className="page__back" href={href}><Icon glyph={ArrowLeft} />{children}</Link>;
}

export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="page__head">
      <h1 className="page__title">{title}</h1>
      {children}
    </div>
  );
}

export function PageFoot({ children }: { children: ReactNode }) {
  return <p className="page__foot">{children}</p>;
}
