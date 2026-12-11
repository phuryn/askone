"use client";

import Link from "next/link";
import { useId, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Copy, Download } from "lucide-react";
import { Icon } from "./Icon";
import { Overlay, type OverlayHandle } from "./Overlay";
import { Btn } from "./primitives";
import { LOGO_FILES } from "@/lib/brand-facts";
import { useSvgCopy } from "./useSvgCopy";

export { LOGO_FILES } from "@/lib/brand-facts";
export { LOGO_COPIED, LOGO_COPY_FAILED } from "./useSvgCopy";

/** Without the Popover API (Safari before 17) the menu cannot open, so the
 *  logo keeps the browser's own context menu there. */
const popovers = () => typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;

/** AskOne's logo in a top bar, and its menu (owner, `2026-12-08`: the brand
 *  kit). A left click still goes home. A right-click, the keyboard's menu key
 *  or Shift+F10 opens a menu that copies the logo as SVG and downloads it for
 *  light or dark backgrounds, or the whole brand kit, so a host making slides
 *  about their session takes the real logo rather than a screenshot of it.
 *
 *  A long press on a phone keeps the browser's own menu for a link (open in a
 *  new tab, copy the address): those are what a long press is for there.
 *
 *  The menu is the kit's popover, with ordinary buttons and links and no menu
 *  roles (`design/README.md`, Overlays). The browser handles Escape, a click
 *  outside and the focus return. */
export function LogoLink({ href, fullLoad = false, className, children, "aria-current": current }: {
  href: string;
  /** A plain anchor, for the public bar (`SiteNav`). */
  fullLoad?: boolean;
  className?: string;
  children: ReactNode;
  "aria-current"?: "page";
}) {
  const menuId = useId();
  const link = useRef<HTMLAnchorElement>(null);
  const menu = useRef<OverlayHandle>(null);
  const firstItem = useRef<HTMLButtonElement>(null);
  const pointer = useRef("");
  const { copy, load, status, clearStatus } = useSvgCopy(LOGO_FILES.logo);

  function open(fromKeyboard: boolean) {
    if (!link.current) return;
    clearStatus();
    load().catch(() => undefined);
    menu.current?.open(link.current);
    // From the keyboard, the menu is where the person is now; Tab moves on
    // through it and Escape brings them back to the logo.
    if (fromKeyboard) firstItem.current?.focus();
  }

  const handlers = {
    ref: link,
    className,
    "aria-current": current,
    onPointerDown: (event: PointerEvent) => { pointer.current = event.pointerType; },
    onContextMenu: (event: MouseEvent) => {
      if (pointer.current === "touch" || !popovers()) return;
      event.preventDefault();
      // A right-click reports button 2; the menu key and Shift+F10 do not.
      open(event.button !== 2);
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
      if (!popovers()) return;
      event.preventDefault();
      pointer.current = "";
      open(true);
    },
  };

  return <>
    {fullLoad ? <a href={href} {...handlers}>{children}</a> : <Link href={href} {...handlers}>{children}</Link>}
    <Overlay ref={menu} presentation="popover" id={menuId} label="AskOne logo" className="overlay--logo"
      onOpenChange={() => undefined}>
      <Btn ref={firstItem} type="button" variant="ghost" size="sm" tap onClick={async () => {
        if (await copy()) menu.current?.close();
      }}>
        <Icon glyph={Copy} size={15} /> Copy logo as SVG
      </Btn>
      <Btn variant="ghost" size="sm" tap href={LOGO_FILES.logo} fullLoad download="askone-logo.svg"
        onClick={() => menu.current?.close()}>
        <Icon glyph={Download} size={15} /> Download logo (SVG)
      </Btn>
      <Btn variant="ghost" size="sm" tap href={LOGO_FILES.logoDark} fullLoad download="askone-logo-dark.svg"
        onClick={() => menu.current?.close()}>
        <Icon glyph={Download} size={15} /> Download logo for dark backgrounds (SVG)
      </Btn>
      <Btn variant="ghost" size="sm" tap href={LOGO_FILES.kit} fullLoad download="askone-brand-kit.zip"
        onClick={() => menu.current?.close()}>
        <Icon glyph={Download} size={15} /> Download brand kit (.zip)
      </Btn>
    </Overlay>
    <span role="status" className="logo-status">{status}</span>
  </>;
}
