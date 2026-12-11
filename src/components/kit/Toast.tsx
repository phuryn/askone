import type { ReactNode } from "react";

/** A brief, non-modal receipt with an optional action. The region announces
 * the outcome without moving focus away from the person's current task. */
export function Toast({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="toast"><span role="status">{children}</span>{action}</div>;
}
