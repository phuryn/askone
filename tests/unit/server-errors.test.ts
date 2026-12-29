import type { ErrorEvent, EventHint, NodeOptions } from "@sentry/node";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestError } from "@/instrumentation";
import { errorBudget, reportingOptions } from "@/lib/server-errors";
import PrivacyPage from "@/app/privacy/page";
import TestFaultPage from "@/app/diagnostics/fault/page";

const sdk = vi.hoisted(() => ({
  init: vi.fn(), captureException: vi.fn(), flush: vi.fn(), send: vi.fn(),
  config: { APP_URL: "http://localhost:3000", APP_ENVIRONMENT: "development", SENTRY_DSN: "", SENTRY_TEST_ENABLED: "1", NETLIFY: "", DEPLOY_PRIME_URL: "" },
}));
vi.mock("@sentry/node", () => ({
  init: sdk.init, makeNodeTransport: () => ({ send: sdk.send, flush: sdk.flush }),
}));
vi.mock("@/lib/env", () => ({ env: () => sdk.config }));

const dsn = "http://" + "a".repeat(32) + "@127.0.0.1:4192/1";
const commit = "b".repeat(40);
const context = { routerKind: "App Router", routeType: "action", routePath: "/rooms/[code]/page", revalidateReason: undefined } as const;
const request = { path: "/rooms/ABCDEF?secret", method: "POST", headers: { cookie: "secret" } };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  Object.assign(sdk.config, { SENTRY_DSN: "", APP_URL: "http://localhost:3000", SENTRY_TEST_ENABLED: "1" });
});

describe("server fault disclosure and delivery", () => {
  it("does not initialize without a DSN, on the edge or for proxy faults", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    await onRequestError(new Error(), request, context);
    expect(renderToStaticMarkup(createElement(PrivacyPage))).not.toContain("Sentry");
    expect(() => TestFaultPage()).toThrow(/404/);
    sdk.config.SENTRY_DSN = dsn;
    vi.stubEnv("SENTRY_DSN", dsn);
    await onRequestError(new Error(), request, { ...context, routeType: "proxy" });
    vi.stubEnv("NEXT_RUNTIME", "edge");
    await onRequestError(new Error(), request, context);
    expect(sdk.init).not.toHaveBeenCalled();
  });

  // Rounds 91 and 92: a preview or branch deploy carries its site's APP_URL. It never
  // reports, never names Sentry on /privacy and never shows the test page.
  it("never reports, discloses or tests from a preview or branch deploy", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("SENTRY_DSN", dsn);
    sdk.init.mockReturnValue(sdk);
    Object.assign(sdk.config, { SENTRY_DSN: dsn, DEPLOY_PRIME_URL: "https://deploy-preview-7--example.netlify.app" });
    try {
      await onRequestError(new Error(), request, context);
      expect(sdk.init).not.toHaveBeenCalled();
      expect(renderToStaticMarkup(createElement(PrivacyPage))).not.toContain("Sentry");
      expect(() => TestFaultPage()).toThrow(/404/);
      sdk.config.DEPLOY_PRIME_URL = "";
      expect(renderToStaticMarkup(createElement(PrivacyPage))).toContain("Sentry");
      expect(() => TestFaultPage()).not.toThrow();
    } finally {
      sdk.config.DEPLOY_PRIME_URL = "";
    }
  });

  it("rechecks the site inside the action, even with both switches on", async () => {
    sdk.config.SENTRY_DSN = dsn;
    const action = TestFaultPage().props.action;
    sdk.config.APP_URL = "https://askone.org";
    expect(() => TestFaultPage()).toThrow(/404/);
    await expect(action(new FormData())).rejects.toThrow(/404/);
    sdk.config.APP_URL = "http://localhost:3000";
    sdk.config.SENTRY_TEST_ENABLED = "";
    await expect(action(new FormData())).rejects.toThrow(/404/);
  });

  it("discloses the configured processor and checks the actual SDK options and awaited flush", async () => {
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("SENTRY_DSN", dsn);
    sdk.config.SENTRY_DSN = dsn;
    sdk.init.mockReturnValue(sdk);
    const error = new Error("private input");
    let flushed = false;
    sdk.flush.mockImplementation(async () => { await new Promise(resolve => setImmediate(resolve)); flushed = true; });
    await onRequestError(error, request, context);
    expect(flushed).toBe(true);
    expect(sdk.flush).toHaveBeenCalledWith(1500);
    expect(sdk.captureException).toHaveBeenCalledWith(error, { originalException: error, data: { nextRoute: context } });
    const options: NodeOptions = sdk.init.mock.calls[0][0];
    const page = renderToStaticMarkup(createElement(PrivacyPage));
    expect(page).toContain("<strong>Sentry</strong>");
    expect(page).not.toContain(dsn);
    expect(options).toMatchObject({
      dsn, environment: "development", sampleRate: 1, defaultIntegrations: false,
      maxBreadcrumbs: 0, enableOpenTelemetrySetup: false, sendClientReports: false,
      dataCollection: { userInfo: false, httpHeaders: false, cookies: false, httpBodies: [],
        urlQueryParams: false, frameContextLines: 0, stackFrameVariables: false, databaseQueryData: false },
    });
    expect(options.tracesSampleRate).toBeUndefined();
    const event = await options.beforeSend!({ type: undefined, message: error.message }, sdk.captureException.mock.calls[0][1]);
    expect(event?.transaction).toBe("/rooms/[id]");
    expect(JSON.stringify(event)).not.toContain(error.message);
    await onRequestError(new Error(), request, context);
    expect(sdk.captureException).toHaveBeenCalledTimes(1);
  });

  it("admits only a scrubbed error, including when SDK fields quote submitted values", async () => {
    const ticket = "AZaz_09-".repeat(5) + "_-1";
    const hash = "ABCdef09".repeat(8);
    const privateText = ["user_457", "org_789", "person@example.org", "192.0.2.1", "2001:db8::1",
      "askone_visitor=secret", "/api/answer-stop/secret", "/keep/secret", "/h/short", "/k/short",
      "/x/" + ticket, "/x/" + hash, "Key (x)=(my answer)"].join(" ");
    const event: ErrorEvent = {
      type: undefined, timestamp: 1234, event_id: "c".repeat(32), user: { id: "user_457", email: "person@example.org" },
      request: { url: "https://askone.org/k/short?" + privateText, query_string: privateText, cookies: { askone_visitor: "secret" },
        headers: { authorization: privateText }, data: { form: privateText } },
      message: privateText, transaction: privateText, extra: { details: privateText }, tags: { account: privateText },
      breadcrumbs: [{ message: privateText }], contexts: { app: { app_name: privateText } }, fingerprint: [privateText],
      exception: { values: [{ type: "PostgrestError", value: privateText, stacktrace: { frames: [
        { filename: privateText },
        { filename: "/var/task/.next/server/chunks/ssr/src_03ismdzfsh33j._.js", lineno: 1, colno: 234,
          function: privateText, context_line: privateText, vars: { text: privateText } },
      ] } }] },
    };
    const hint: EventHint = { originalException: { code: "23505", details: privateText }, data: { nextRoute: context },
      attachments: [{ filename: "dump", data: privateText }] };
    const options = reportingOptions(dsn, "https://askone.org", commit);
    const clean = await options.beforeSend!(event, hint);
    expect(clean).toEqual({
      type: undefined, event_id: event.event_id, timestamp: 1234, level: "error", platform: "node", environment: "production",
      release: commit, transaction: "/rooms/[id]", tags: { route: "/rooms/[id]", operation: "action", code: "23505" },
      fingerprint: ["{{ default }}", "/rooms/[id]", "action"],
      exception: { values: [{ type: "PostgrestError", value: "PostgrestError 23505", mechanism: { type: "nextjs", handled: false },
        stacktrace: { frames: [{ filename: "server/chunks/ssr/src_03ismdzfsh33j._.js", lineno: 1, colno: 234, in_app: true }] } }] },
    });
    expect(hint.attachments).toEqual([]);
    expect(await options.beforeSend!(event, {})).toBeNull();
    for (const [prefix, value] of [["api/answer-stop", "short"], ["keep", "short"], ["h", "short"],
      ["k", "short"], ["other", ticket], ["other", hash]]) {
      const nextRoute = { ...context, routePath: "/" + prefix + "/" + value + "?secret" };
      const result = await options.beforeSend!(event, { data: { nextRoute } });
      expect(result?.transaction).toBe("/" + prefix + "/[id]");
    }
    const transport = options.transport!({ url: "", recordDroppedEvent: vi.fn() });
    const header = { event_id: event.event_id!, sent_at: new Date().toISOString() };
    await transport.send([header, [[{ type: "event" }, event]]]);
    expect(sdk.send).not.toHaveBeenCalled();
    await transport.send([header, [[{ type: "event" }, clean!]]]);
    expect(sdk.send).toHaveBeenCalledOnce();
  });

  it("bounds both a single hot operation and a general burst per warm instance", () => {
    const admit = errorBudget();
    expect(admit("/r", 0)).toBe(true);
    for (let i = 0; i < 10_000; i++) expect(admit("/r", i)).toBe(false);
    for (let i = 0; i < 4; i++) expect(admit(String(i), 10_000)).toBe(true);
    expect(admit("another", 20_000)).toBe(false);
    expect(admit("/r", 3_600_000)).toBe(true);
  });
});
