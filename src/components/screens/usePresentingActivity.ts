"use client";

import { useEffect, useState } from "react";

export const PRESENTING_IDLE_MS = 2_500;

/** Shared with Zoom's presenting bar. Keyboard focus can keep an individual
 * control visible after the activity timer expires. */
export function usePresentingActivity({ pointerOnly = false } = {}) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = () => {
      setVisible(true);
      clearTimeout(timer);
      timer = setTimeout(() => setVisible(false), PRESENTING_IDLE_MS);
    };
    const showFromKey = () => {
      if (!pointerOnly) return show();
      // The focused row owns the controls after switching to the keyboard,
      // even if the pointer is still resting over another row.
      clearTimeout(timer);
      setVisible(false);
    };
    window.addEventListener("pointermove", show);
    window.addEventListener("keydown", showFromKey);
    if (pointerOnly) window.addEventListener("pointerdown", show);
    return () => {
      window.removeEventListener("pointermove", show);
      window.removeEventListener("keydown", showFromKey);
      if (pointerOnly) window.removeEventListener("pointerdown", show);
      clearTimeout(timer);
    };
  }, [pointerOnly]);
  return visible;
}
