import "server-only";
import type { Instrumentation } from "next";
import { init, makeNodeTransport, type ErrorEvent, type EventHint, type ExhaustiveDataCollection, type NodeOptions, type StackFrame } from "@sentry/node";
import { env } from "./env";
import { reportingDsn } from "./env-schema";

type Context = Parameters<Instrumentation.onRequestError>[2];

// The SDK's v11 replacement for sendDefaultPii: false. An SDK upgrade adding
// another collection category must fail typecheck until we decide on it.
const noContent = { inputs: false, outputs: false };
const dataCollection = {
  userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false,
  graphQL: { document: false, variables: false }, genAI: noContent, mcp: noContent,
  databaseQueryData: false, queues: false, stackFrameVariables: false, frameContextLines: 0,
} satisfies ExhaustiveDataCollection;

// Only Next's file route, never request.path or the SDK's transaction. Replace
// dynamic segments (including room codes) and fail closed on non-route text.
function routeName(template: string) {
  const segments = template.split(/[?#]/, 1)[0].replace(/\/(page|route)$/, "").split("/");
  return segments.map((part, i) => {
    if (!part) return "";
    if (/^(answer-stop|keep|k|h)$/i.test(segments[i - 1])) return "[id]";
    return /^(?:[a-z][a-z0-9-]{0,41}|\.well-known)$/.test(part) ? part : "[id]";
  }).join("/") || "/";
}

const classes = new Set(["Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError", "URIError",
  "AggregateError", "PostgrestError", "DatabaseError", "ZodError", "AbortError", "TimeoutError"]);

// Keep only generated Next chunk locations. Drop machine paths, function
// names, source text, local variables and any frame pointing at a URL.
function location(frame: StackFrame): StackFrame[] {
  const path = frame.filename?.replaceAll("\\", "/");
  if (!path || path.includes("://")) return [];
  const file = path.match(/(?:^|\/)server\/(chunks\/(?:ssr\/)?[\w[\]-]*_[a-z0-9_-]{13}\._\.js)$/)?.[1];
  if (!file || /user_|org_|[a-f0-9]{64}/i.test(file)) return [];
  return [{ filename: "server/" + file, lineno: frame.lineno, colno: frame.colno, in_app: !file.includes("node_modules_") }];
}

export function reportingOptions(dsn: string, appUrl: string, commit?: string): NodeOptions {
  const environment = new URL(appUrl).origin === "https://askone.org" ? "production" : "development";
  const release = commit && /^[0-9a-f]{40}$/i.test(commit) ? commit : undefined;
  const scrubbed = new WeakSet<object>();

  // Rebuild the event from a short allowlist. Even the exception message
  // can contain form data, a URL or a quoted Postgres key.
  function beforeSend(event: ErrorEvent, hint: EventHint): ErrorEvent | null {
    const context: Context | undefined = hint.data?.nextRoute;
    if (!context || context.routeType === "proxy") return null;
    hint.attachments = [];
    const route = routeName(context.routePath);
    const exception = event.exception?.values?.at(-1);
    const original = hint.originalException;
    const rawCode = original && typeof original === "object" && "code" in original ? original.code : undefined;
    const code = typeof rawCode === "string" && /^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(rawCode) ? rawCode : undefined;
    const type = exception?.type && classes.has(exception.type) ? exception.type : code ? "DatabaseError" : "Error";
    const frames = exception?.stacktrace?.frames?.flatMap(location);
    const clean: ErrorEvent = {
      type: undefined, event_id: event.event_id, timestamp: event.timestamp, level: "error", platform: "node",
      environment, release, transaction: route,
      fingerprint: ["{{ default }}", route, context.routeType],
      tags: { route, operation: context.routeType, ...(code && { code }) },
      exception: { values: [{
        type, value: code ? type + " " + code : type,
        mechanism: { type: "nextjs", handled: false },
        ...(frames?.length && { stacktrace: { frames } }),
      }] },
    };
    scrubbed.add(clean);
    return clean;
  }

  return {
    dsn, environment, release, sampleRate: 1, dataCollection, beforeSend,
    defaultIntegrations: false, maxBreadcrumbs: 0, sendClientReports: false,
    enableOpenTelemetrySetup: false, enableRuntimeChannelInjection: false,
    tracePropagationTargets: [], spotlight: false,
    // SDK-internal errors bypass beforeSend. Admit only an envelope with
    // exactly one event that went through our allowlist, no other item.
    transport(options) {
      const transport = makeNodeTransport(options);
      return {
        flush: timeout => transport.flush(timeout),
        send(envelope) {
          const items = envelope[1];
          const item = items[0];
          if (items.length !== 1 || item[0].type !== "event" || typeof item[1] !== "object" || !scrubbed.has(item[1])) {
            return Promise.resolve({});
          }
          return transport.send(envelope);
        },
      };
    },
  };
}

// A hot route costs at most one event per operation per hour in a
// warm function. Bound the map and total burst even during a site-wide fault.
export function errorBudget() {
  const recent = new Map<string, number>();
  return (key: string, now: number) => {
    for (const [name, time] of recent) if (now - time >= 3_600_000) recent.delete(name);
    if (recent.has(key) || recent.size >= 5) return false;
    recent.set(key, now);
    return true;
  };
}

const admit = errorBudget();
let client: ReturnType<typeof init>;

export async function reportError(error: unknown, context: Context) {
  const config = env();
  const dsn = reportingDsn(config);
  if (!dsn || !admit(context.routeType + ":" + routeName(context.routePath), Date.now())) return;
  client ??= init(reportingOptions(dsn, config.APP_URL, process.env.COMMIT_REF));
  client?.captureException(error, { originalException: error, data: { nextRoute: context } });
  await client?.flush(1500);
}
