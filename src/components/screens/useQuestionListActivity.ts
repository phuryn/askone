"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { PRESENTING_IDLE_MS } from "./usePresentingActivity";

/** What holds the order until it closes: a row menu, and the confirmation a
 * menu opens (Ban), which would leave the top layer if its row moved. Safari
 * before 17 has no Popover API and throws on `:popover-open` (round 36 #1). */
function openInList(within: string) {
  const popovers = typeof CSS !== "undefined" && CSS.supports("selector(:popover-open)");
  return `${within} ${popovers ? ":is(:popover-open, dialog[open])" : "dialog[open]"}`;
}

/** Pointer motion and recent key presses hold the order during interaction.
 * An open menu or confirmation holds it until it closes. */
export function useQuestionListActivity(scope: RefObject<HTMLElement | null>, within = "") {
  const [pointerActive, setPointerActive] = useState(false);
  const [listActive, setListActive] = useState(false);
  const lastListActivity = useRef(false);
  const keyboardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusAfterReorder = useRef<{ control: HTMLElement; onRemoved?: () => void } | null>(null);

  const focusSelector = `${within} :focus-visible`;
  const menuSelector = openInList(within);
  const readListActivity = useCallback((list: HTMLElement | null) => {
    const active = Boolean(list?.querySelector(menuSelector)
      || (keyboardTimer.current !== null && list?.querySelector(focusSelector)));
    // A layout update can run inside an optimistic moderation render.
    // Dispatch only changes so that render has a chance to settle.
    if (active === lastListActivity.current) return;
    lastListActivity.current = active;
    setListActive(active);
  }, [focusSelector, menuSelector]);

  function preserveFocusOnReorder(onRemoved?: () => void) {
    const control = scope.current?.querySelector<HTMLElement>(focusSelector);
    focusAfterReorder.current = control ? { control, onRemoved } : null;
  }
  // A concurrent state change can unmount a focused control without blur.
  useLayoutEffect(() => {
    const focus = focusAfterReorder.current;
    focusAfterReorder.current = null;
    // Moving a keyed row can blur its button even when React keeps the node.
    if (focus && document.activeElement === document.body) {
      if (focus.control.isConnected) focus.control.focus({ preventScroll: true });
      else focus.onRemoved?.();
    }
    readListActivity(scope.current);
  });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const pointerMoved = () => {
      setPointerActive(true);
      clearTimeout(timer);
      timer = setTimeout(() => setPointerActive(false), PRESENTING_IDLE_MS);
    };
    const list = scope.current;
    const check = () => queueMicrotask(() => {
      if (list?.isConnected) readListActivity(list);
    });
    const focusLeft = (event: FocusEvent) => {
      // The browser can run microtasks before the destination gains focus.
      // Let focusin check moves within this scope so Tab keeps the hold.
      if (event.relatedTarget instanceof Node && list?.contains(event.relatedTarget)) return;
      check();
    };
    const keyPressed = () => {
      if (keyboardTimer.current !== null) clearTimeout(keyboardTimer.current);
      keyboardTimer.current = setTimeout(() => {
        keyboardTimer.current = null;
        readListActivity(list);
      }, PRESENTING_IDLE_MS);
      check();
    };
    window.addEventListener("pointermove", pointerMoved);
    // Tab can start outside the list. The focus events check its destination.
    window.addEventListener("keydown", keyPressed, true);
    list?.addEventListener("focusin", check);
    list?.addEventListener("focusout", focusLeft);
    list?.addEventListener("toggle", check, true);
    return () => {
      clearTimeout(timer);
      if (keyboardTimer.current !== null) clearTimeout(keyboardTimer.current);
      keyboardTimer.current = null;
      window.removeEventListener("pointermove", pointerMoved);
      window.removeEventListener("keydown", keyPressed, true);
      list?.removeEventListener("focusin", check);
      list?.removeEventListener("focusout", focusLeft);
      list?.removeEventListener("toggle", check, true);
    };
  }, [scope, readListActivity]);
  return { listActive: pointerActive || listActive, preserveFocusOnReorder };
}
