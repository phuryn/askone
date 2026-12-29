import type { Instrumentation } from "next";
import { after } from "next/server";

// No register() or global tracer. The first Node request error loads the SDK.
// Next can stream render/action errors without waiting for its React callback,
// so also give the same promise to the runtime's waitUntil via after().
export const onRequestError: Instrumentation.onRequestError = async (error, _request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs" || context.routeType === "proxy" || !process.env.SENTRY_DSN) return;

  const delivery = import("./lib/server-errors")
    .then(({ reportError }) => reportError(error, context))
    .catch(() => { /* Reporting must never replace the original fault. */ });
  try { after(delivery); } catch { /* Outside a render scope only the awaited hook is available. */ }
  await delivery;
};
