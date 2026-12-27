import type { ReactNode } from "react";

export type ShotFrame = "phone" | "window" | "wall" | "code" | "meeting" | "chat" | "slide";

/** Frames contain illustrative markup only. Give the picture its meaning in the caption. */
export function Shot({ frame, label, caption, compact, children }: {
  frame: ShotFrame; label: string; caption: string; compact?: boolean; children: ReactNode;
}) {
  return <figure className={`shot shot--${frame}`}>
    <div className="shot__stage" inert aria-hidden="true" data-theme={frame === "code" ? "dark" : undefined}>
      <div className="shot__label">{label}</div>
      <div className="shot__scene">{children}</div>
    </div>
    <figcaption className={compact ? "visually-hidden" : "shot__caption"}>{caption}</figcaption>
  </figure>;
}
