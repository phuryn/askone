import Link from "next/link";
import type { ComponentProps } from "react";
import { isPublicRoomPath } from "@/lib/embed-policy";
import { guides, pricing, publicFooterGroups, status, support } from "./public-navigation";

const terms = { label: "Terms of Use", href: "/terms" };
const privacy = { label: "Privacy", href: "/privacy" };
const PUBLIC_LEGAL_LINKS = [terms, privacy];
const ROOM_LEGAL_LINKS = [terms, privacy, status, support];
const SLIM_LINKS = [pricing, guides, ...ROOM_LEGAL_LINKS];

/** Our own pages navigate client-side, except a room page: the room surface
 *  renders without `ClerkProvider`, and a client-side navigation would keep
 *  the root layout it came from, so the demo link loads a new document (Phase
 *  014 review round 1, `2026-12-07`). */
export function FootLink({ href, label, newTab = false, children = label, ...attributes }: ComponentProps<"a"> & { href: string; label: string; newTab?: boolean }) {
  const target = newTab || !href.startsWith("/") ? { target: "_blank", rel: "noopener noreferrer" } : {};
  return href.startsWith("/") && !isPublicRoomPath(href)
    ? <Link href={href} {...attributes} {...target}>{children}</Link>
    : <a href={href} {...attributes} {...target}>{children}</a>;
}

/** `.foot` — the site footer.
 *
 *  Screen includes it everywhere except the projector, where legal links are
 *  noise on a wall. Slim links open separately to preserve a participant's
 *  draft, scroll position and queue when they read the policy mid-session.
 *
 *  `publicFooter` is the headed map on the public pages (Phase 014, owner
 *  `2026-12-07`: AskOne's surfaces were hard to discover). Its own routes open
 *  in the same tab, as any site's footer does; nobody there has a draft to
 *  lose. Every destination must exist: `tests/unit/footer.test.ts` walks them.
 *  No `/#anchor`: `/` sends a signed-in visitor to `/rooms`. */
export function Foot({ branded = false, publicFooter }: { branded?: boolean; publicFooter?: { demoCode?: string } }) {
  const copyright = `© ${new Date().getFullYear()} HURYN Sp. z o.o.`;
  if (publicFooter) return (
    <footer className="foot foot--map">
      <div className="foot__inner">
        <div className="foot__brand">
          <strong>AskOne</strong>
          <p>Live Q&amp;A, polls and quizzes for talks, webinars and cohort sessions.</p>
        </div>
        <nav className="foot__cols" aria-label="Footer">
          {publicFooterGroups(publicFooter.demoCode).map(({ heading, links }) => (
            <div className="foot__col" key={heading}>
              <h2 className="foot__head">{heading}</h2>
              <ul role="list">
                {links.map(({ href, label }) => <li key={href}><FootLink href={href} label={label} /></li>)}
              </ul>
            </div>
          ))}
        </nav>
        <p className="foot__fine foot__fine--links">
          <span>{copyright}</span>
          {PUBLIC_LEGAL_LINKS.map(link => <FootLink key={link.href} {...link} />)}
          <span>Essential cookies only</span>
        </p>
      </div>
    </footer>
  );
  const links = branded ? ROOM_LEGAL_LINKS : SLIM_LINKS;
  return (
    <footer className="foot">
      <div className="foot__inner">
        <div className="foot__links">
          {links.map(link => <FootLink key={link.href} {...link} newTab />)}
        </div>
        <span className="foot__fine">
          {copyright} · Essential cookies only
        </span>
      </div>
    </footer>
  );
}
