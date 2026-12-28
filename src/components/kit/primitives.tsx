import Link from "next/link";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { Foot } from "./Foot";
import { RoomBrand } from "./RoomBrand";
import type { RoomOfferVariant } from "@/lib/room-offer";

/* The small primitives of `design/kit.css`, one component per block. Each keeps
   the kit's class name; screens compose components, never class strings. */

/** `.screen` — the root of any screen: paints the ground, sets the focus ring. */
/** `measure` gives a screen the participant reading width without the
 *  participant's offer footer: a host panel opened in a desktop browser
 *  would otherwise stretch across the window (L3). */
export function Screen({ children, participant = false, projector = false, compact = false, measure = false, branded = false, demo = false, demoDisclosure = false, meeting = false, publicFooter, offer }: {
  children: ReactNode;
  participant?: boolean;
  projector?: boolean;
  compact?: boolean;
  measure?: boolean;
  branded?: boolean;
  demo?: boolean;
  demoDisclosure?: boolean;
  meeting?: boolean;
  publicFooter?: { demoCode?: string };
  offer?: RoomOfferVariant;
}) {
  // The wall omits legal navigation; compact embeds put Privacy/Terms in their
  // meeting toolbar. Ordinary participants keep the shared footer, which drops
  // Pricing and Guides in a branded room (Phase 014); public pages pass
  // `publicFooter` for the headed map. The two brand slots are still two, not
  // one, and they still never both render — but only the footer is this
  // component's. The paid letterhead moved into `RoomHead` on `2026-09-21` so
  // it shares the room panel's surface and gutter; `branded` stays here because
  // `RoomBrand` refuses the branded case and so still needs to know (owner
  // decisions `2026-09-20` and `2026-09-21`; the stamp, not the logo, since
  // Phase 014).
  //
  // `demo` is the demo room, which never takes a promotion of its own beyond
  // the short offer. `demoDisclosure` identifies the open, non-embedded demo
  // view, and `RoomBrand` decides what follows: an invitation, its reset
  // disclosure, and a click tagged as the demo rather than as an ordinary room.
  // It is named for the subject and not for either effect, because there is
  // one fact here and two consequences: a name like `offerHook` would describe
  // the half you can see and quietly drop the half you measure (`AGENTS.md §
  // 1.7`). They are props rather than something this component works out,
  // because `Screen` has no idea which room it wraps.
  //
  // `meeting` says the screen is inside a meeting app's panel, which cannot
  // open the offer's new tab, so `RoomBrand` gives the address as text. It is
  // not `compact`: that is a layout, and the next compact screen need not be
  // in a meeting (`AGENTS.md § 1.7`, rename rather than widen).
  const content = <>{children}
    {participant && <RoomBrand branded={branded} demo={demo} demoDisclosure={demoDisclosure} meeting={meeting} variant={offer} />}
    {!projector && !compact && <Foot branded={participant && branded} publicFooter={publicFooter} />}
  </>;
  return <div className={compact ? "screen screen--embed" : "screen"} data-room-offer={offer}>{participant || measure ? <div className="screen__content">{content}</div> : content}</div>;
}

/** `.stack` / `.cluster` / `.push` — the only layout helpers. */
export function Stack({ gap, children }: { gap?: string; children: ReactNode }) {
  return (
    <div className="stack" style={gap ? ({ "--gap": gap } as CSSProperties) : undefined}>
      {children}
    </div>
  );
}

export function Cluster({
  gap,
  push,
  as: As = "div",
  label,
  className,
  children,
}: {
  gap?: string;
  push?: boolean;
  as?: "div" | "span";
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <As
      role={label ? "group" : undefined}
      aria-label={label}
      className={["cluster", push && "push", className].filter(Boolean).join(" ")}
      style={gap ? ({ "--gap": gap } as CSSProperties) : undefined}
    >
      {children}
    </As>
  );
}

/** `.label` — the mono micro-caption above every number and field. */
export function Label({ bright, children }: { bright?: boolean; children?: ReactNode }) {
  return <span className={bright ? "label label--bright" : "label"}>{children}</span>;
}

/** `.lamp` — one dot, one state. Live pulses; nothing else does. */
export function Lamp({ state = "off" }: { state?: "off" | "live" | "good" }) {
  const mod = state === "off" ? "" : ` lamp--${state}`;
  return <span className={`lamp${mod}`} />;
}

/** `.chip` — a state a participant can see, never a decoration. */
export function Chip({
  tone,
  wall,
  children,
}: {
  tone?: "live" | "answered";
  wall?: boolean;
  children: ReactNode;
}) {
  return <span className={["chip", tone && `chip--${tone}`, wall && "chip--wall"].filter(Boolean).join(" ")}>{children}</span>;
}

/** `.onair` — the inline marker in a panel head. */
export function OnAir({ children }: { children: ReactNode }) {
  return (
    <span className="onair">
      <Lamp state="live" />
      {children}
    </span>
  );
}

type BtnProps = ComponentProps<"button"> & {
  /** `danger` is ghost's destructive twin (`design/README.md`, button tiers). */
  variant?: "primary" | "ghost" | "quiet" | "danger";
  size?: "sm";
  tap?: boolean;
  /** Render the button as a link. Same shape, same target size. */
  href?: string;
  /** Only with `href` — the projector opens on the screen at the front of the
   *  room, which is usually a second window. */
  target?: string;
  rel?: string;
  /** Only with `href`: a plain anchor, so the browser loads a new document.
   *  A link from a Clerk page into a room page needs it, because the room
   *  surface renders without `ClerkProvider` and a client-side navigation keeps
   *  the root layout it came from (Phase 014 review round 1, `2026-12-07`). */
  fullLoad?: boolean;
  /** Only with `href` and `fullLoad`: save the file under this name rather
   *  than open it (the logo's menu, `LogoLink`). */
  download?: string;
};

/** `.btn` — every push control. */
export function Btn({ variant, size, tap, className, href, target, rel, fullLoad = false, download, ...rest }: BtnProps) {
  const cls = [
    "btn",
    variant && `btn--${variant}`,
    size && `btn--${size}`,
    tap && "btn--tap",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  if (href && fullLoad) {
    return <a {...(rest as ComponentProps<"a">)} href={href} target={target} rel={rel} download={download} className={cls} />;
  }
  if (href) {
    return (
      <Link
        {...(rest as Omit<ComponentProps<typeof Link>, "href">)}
        href={href}
        target={target}
        rel={rel}
        className={cls}
      />
    );
  }
  return <button className={cls} {...rest} />;
}

/** `.mono-action` — a text control belonging to the machine value beside it.
 *  With `download` it is an anchor: the browser saves the file itself, so a
 *  QR image needs no script and no round trip. */
export function MonoAction({
  className,
  download,
  href,
  target,
  rel,
  icon,
  quiet,
  row,
  btn,
  danger,
  done,
  ...rest
}: ComponentProps<"button"> & {
  download?: string;
  href?: string;
  target?: string;
  rel?: string;
  /** A 44px square holding an icon and **nothing else** — any visible label
   *  overflows it. Use `btn` when the control has a word on it. */
  icon?: boolean;
  /** Use the surface's text ink and leave the resting edge to forced colours. */
  quiet?: boolean;
  /** A full-width text action with room for an icon at the end. */
  row?: boolean;
  /** A bordered action that sizes to its label and keeps the 44px height. */
  btn?: boolean;
  /** Destructive: it says so on hover, and `.qrow__actions` pushes it away
   *  from the controls a moderator uses all session. */
  danger?: boolean;
  done?: boolean;
}) {
  const cls = [
    "mono-action",
    icon && "mono-action--icon",
    quiet && "mono-action--quiet",
    row && "mono-action--row",
    btn && "mono-action--btn",
    danger && "mono-action--danger",
    done && "is-done",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  if (href) {
    return (
      <a
        className={cls}
        href={href}
        download={download}
        target={target}
        rel={rel}
        {...(rest as unknown as ComponentProps<"a">)}
      />
    );
  }
  return <button className={cls} {...rest} />;
}
