"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, Menu } from "lucide-react";
import { ThemeSwitch } from "@/components/ThemeSwitch";
import { FootLink } from "./Foot";
import { Icon } from "./Icon";
import { LanderLink, LanderMark, LanderNav } from "./Lander";
import { LogoLink } from "./LogoLink";
import { Overlay } from "./Overlay";
import { Btn, Lamp, MonoAction } from "./primitives";
import { publicHeaderGroups, publicHeaderPages } from "./public-navigation";
import { usePublicSignedIn } from "./usePublicSignedIn";
import { capturePublicSignupSource, PublicSignupButton } from "./PublicSignupButton";

const SHEET_ID = "public-nav-sheet";

function closePanels(nav: HTMLElement | null) {
  if (typeof HTMLElement.prototype.hidePopover !== "function") return;
  nav?.querySelectorAll<HTMLElement>(".overlay--nav-panel:popover-open")
    .forEach(menu => menu.hidePopover());
}

// Position the top-layer panel in document coordinates. Native popovers
// arrived before CSS anchor positioning in the oldest supported browsers.
function positionPanel(trigger: HTMLButtonElement) {
  const panel = trigger.popoverTargetElement;
  if (!(panel instanceof HTMLElement)) return;
  const { left, bottom } = trigger.getBoundingClientRect();
  panel.style.left = `${left + window.scrollX}px`;
  panel.style.top = `${bottom + window.scrollY}px`;
}

function openPanel(event: MouseEvent<HTMLButtonElement>) {
  // Safari leaves a clicked button unfocused. Give the panel an invoker to restore.
  event.currentTarget.focus({ preventScroll: true });
  positionPanel(event.currentTarget);
}

function PublicAccountLinks({ signedIn, sheet = false }: { signedIn: boolean; sheet?: boolean }) {
  const size = sheet ? undefined : "sm";
  if (signedIn) return <Btn variant="primary" size={size} tap fullLoad href="/rooms">Your rooms</Btn>;

  const signIn = <a className="lander__link" href="/sign-in">Sign in</a>;
  return <>
    {sheet ? signIn : <div className="site-nav__sign-in">{signIn}</div>}
    <PublicSignupButton variant="primary" size={size} tap fullLoad href="/sign-up">Start free</PublicSignupButton>
  </>;
}

export function PublicNav({ demoCode, initialSignedIn }: { demoCode?: string; initialSignedIn: boolean }) {
  useEffect(() => { capturePublicSignupSource(); }, []);
  const signedIn = usePublicSignedIn(initialSignedIn);
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const restoreSheetFocus = useRef(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const groups = publicHeaderGroups(demoCode);
  const current = (href: string) => path === href ? "page" : undefined;
  const logo = <LanderMark>
    <LogoLink fullLoad className="lander__home" href="/" aria-current={current("/")}><Lamp />AskOne</LogoLink>
  </LanderMark>;
  const pageLinks = publicHeaderPages.map(({ href, label }) => <LanderLink key={href} href={href} aria-current={current(href)}>{label}</LanderLink>);

  /** A layer closed by a width change hands focus back to the control that
   *  opened it, and that width hides it (Menu at desktop, a panel's trigger at
   *  phone), so a keyboard reader's place would fall to the page. The logo
   *  shows at every width. Focus still on something visible stays put. */
  function keepPlace() {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && active.getClientRects().length > 0) return;
    nav.current?.querySelector<HTMLElement>(".lander__home")?.focus();
  }

  function closeOnLink(event: MouseEvent<HTMLElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (event.target instanceof Element && event.target.closest("a[href]:not([download])")) {
      restoreSheetFocus.current = false;
      closePanels(event.currentTarget);
      setSheetOpen(false);
    }
  }

  useEffect(() => {
    if (!sheetOpen) return;
    document.documentElement.classList.add("site-nav-sheet-open");
    return () => document.documentElement.classList.remove("site-nav-sheet-open");
  }, [sheetOpen]);

  useEffect(() => {
    // Keep this in step with the kit's breakpoint. An open sheet still locks
    // scrolling if its trigger is hidden by a viewport change.
    const bar = nav.current;
    const desktop = window.matchMedia("(min-width: 46rem)");
    let lastDesktop = desktop.matches;
    let dropped = false;
    const clearDrop = () => {
      lastDesktop = desktop.matches;
      dropped = false;
    };
    const recordDrop = (event: FocusEvent) => {
      // Chromium can blur a link hidden by the new width before the change
      // event fires. Only remember a blur during that breakpoint transition.
      dropped = event.relatedTarget === null && desktop.matches !== lastDesktop;
    };
    const onOutsidePress = (event: PointerEvent) => {
      if (event.target instanceof Node && !bar?.contains(event.target)) {
        clearDrop();
        restoreSheetFocus.current = false;
      }
    };
    const closeLayers = () => {
      closePanels(bar);
      setSheetOpen(false);
    };
    const onBreakpoint = () => {
      const active = document.activeElement;
      const held = bar?.contains(active) || ((active === null || active === document.body) && dropped);
      clearDrop();
      closeLayers();
      // The sheet is modal, so this cannot reach past it; its own close
      // handler does that once the dialog has closed.
      if (held) keepPlace();
    };
    const onHistory = () => {
      clearDrop();
      restoreSheetFocus.current = false;
      closeLayers();
    };
    const reposition = () => {
      if (!desktop.matches) return;
      nav.current?.querySelectorAll<HTMLButtonElement>(".site-nav__group > button").forEach(trigger => {
        if (trigger.popoverTargetElement?.matches(":popover-open")) positionPanel(trigger);
      });
    };
    bar?.addEventListener("focusin", clearDrop);
    bar?.addEventListener("focusout", recordDrop);
    desktop.addEventListener("change", onBreakpoint);
    window.addEventListener("pointerdown", onOutsidePress, true);
    window.addEventListener("resize", reposition);
    window.addEventListener("popstate", onHistory);
    return () => {
      bar?.removeEventListener("focusin", clearDrop);
      bar?.removeEventListener("focusout", recordDrop);
      desktop.removeEventListener("change", onBreakpoint);
      window.removeEventListener("pointerdown", onOutsidePress, true);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("popstate", onHistory);
    };
  }, []);

  return <LanderNav ref={nav} aria-label="Main" onClick={closeOnLink}>
    {logo}
    <div className="site-nav__pages">
      {groups.map(({ id, heading, links }) => {
        const panelId = `public-nav-${id}`;
        return <div className="site-nav__group" key={id}>
          <button type="button" className="lander__link site-nav__trigger" popoverTarget={panelId} onClick={openPanel}>
            {heading}<Icon glyph={ChevronDown} size={16} />
          </button>
          <Overlay id={panelId} label={heading} presentation="popover" className="overlay--nav-panel">
            <ul className="site-nav__list" role="list">
              {links.map(({ href, label, description }, index) => {
                const descriptionId = `${panelId}-description-${index}`;
                return <li key={href}>
                  <FootLink href={href} label={label} className="site-nav__item" aria-current={current(href)} aria-label={label} aria-describedby={descriptionId}>
                    <span className="site-nav__name">{label}</span>
                    <span className="site-nav__description" id={descriptionId}>{description}</span>
                  </FootLink>
                </li>;
              })}
            </ul>
          </Overlay>
        </div>;
      })}
      {pageLinks}
    </div>
    <div className="site-nav__actions">
      <ThemeSwitch />
      <PublicAccountLinks signedIn={signedIn} />
      <MonoAction ref={menuButton} type="button" icon quiet className="site-nav__open" aria-label="Menu" aria-haspopup="dialog" aria-controls={SHEET_ID} onClick={() => {
        restoreSheetFocus.current = true;
        setSheetOpen(true);
      }}>
        <Icon glyph={Menu} size={20} />
      </MonoAction>
    </div>
    <Overlay id={SHEET_ID} label="Site menu" presentation="dialog" className="overlay--nav-sheet" title={logo}
      open={sheetOpen} focusClose closeLabel="Close menu" onClose={() => {
        setSheetOpen(false);
        if (!restoreSheetFocus.current) return;
        menuButton.current?.focus({ preventScroll: true });
        keepPlace();
      }}>
      <div className="site-nav__sheet-pages">
        {groups.map(({ id, heading, links }) => (
          <div key={id}>
            <h2 className="site-nav__sheet-heading" id={`${SHEET_ID}-${id}`}>{heading}</h2>
            <ul className="site-nav__list" role="list" aria-labelledby={`${SHEET_ID}-${id}`}>
              {links.map(({ href, label }) => <li key={href}>
                <FootLink href={href} label={label} className="site-nav__item" aria-current={current(href)} />
              </li>)}
            </ul>
          </div>
        ))}
        {pageLinks}
      </div>
      <ThemeSwitch labelled />
      <div className="site-nav__sheet-actions">
        <PublicAccountLinks signedIn={signedIn} sheet />
      </div>
    </Overlay>
  </LanderNav>;
}
