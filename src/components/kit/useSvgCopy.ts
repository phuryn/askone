"use client";

import { useEffect, useRef, useState } from "react";

export const LOGO_COPIED = "Logo copied.";
export const LOGO_COPY_FAILED = "Could not copy the logo. You can download the SVG.";

/** Both the logo menu and brand kit copy the exact file offered for download. */
export function useSvgCopy(href: string) {
  const source = useRef<Promise<string> | null>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (status !== LOGO_COPIED) return;
    const timer = window.setTimeout(() => setStatus(""), 4000);
    return () => window.clearTimeout(timer);
  }, [status]);

  function load() {
    source.current ??= fetch(href).then(response => {
      if (!response.ok) throw new Error(`SVG ${response.status}`);
      return response.text();
    }).catch((error: unknown) => { source.current = null; throw error; });
    return source.current;
  }

  async function copy() {
    try {
      const text = load();
      // Safari needs the clipboard call during the gesture; put the wait inside the ClipboardItem.
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({
          "text/plain": text.then(svg => new Blob([svg], { type: "text/plain" })),
        })]);
      } else {
        await navigator.clipboard.writeText(await text);
      }
      setStatus(LOGO_COPIED);
      return true;
    } catch {
      setStatus(LOGO_COPY_FAILED);
      return false;
    }
  }

  return { copy, load, status, clearStatus: () => setStatus("") };
}
