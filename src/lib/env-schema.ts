import { z } from "zod";
import { demoCodeSchema } from "./demo-config";

export const FAKE_MODERATION_KEY = "test_fake_moderation_key";

/* The environment, as a shape. Pure and importable by tests — `env.ts` is the
   server-only module that parses `process.env` through it.

   Every variable has a placeholder in `.env.example`, a row in the generated
   `docs/environment.md`, and a line here that fails the boot when it is
   missing: the app refuses to boot on a partial configuration. */

export const serverEnvSchema = z.object({
  /** Public origin used for links, cookie security and origin checks. */
  APP_URL: z.url({ protocol: /^https?$/ }).refine(raw => {
    if (!URL.canParse(raw)) return false;
    const url = new URL(raw);
    return !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash;
  }, { message: "Use an HTTP(S) origin without credentials, path, query or fragment.", abort: true }),
  /** Netlify's build marker, carried into the Next bundle by next.config.ts. */
  NETLIFY: z.string().optional(),
  /** The primary HTTPS URL copied in at build time for Netlify previews. */
  DEPLOY_PRIME_URL: z.url({ protocol: /^https$/ }).or(z.literal("")).default(""),
  /** `development` marks a hosted development deployment. It admits the
   *  invoice mock on a non-loopback APP_URL,
   *  and `next.config.ts` sends noindex on every page. Production leaves it
   *  empty, so a production deploy carrying `mock` still refuses to boot. */
  APP_ENVIRONMENT: z.enum(["", "development"]).default(""),
  // Optional error reporting. Never validated here, so no value of either
  // can stop the site; `reportingDsn` and `faultTestEnabled` decide (round 92).
  SENTRY_DSN: z.string().default(""),
  SENTRY_TEST_ENABLED: z.string().default(""),
  /** Explicit off, a development mock, or an HTTPS service. */
  INVOICE_SERVICE_URL: z.union([z.literal("off"), z.literal("mock"), z.url().refine(url => {
    try {
      const parsed = new URL(url);
      return parsed.protocol === "https:" && !parsed.username && !parsed.password && !parsed.search && !parsed.hash;
    } catch { return false; }
  }, "Use off, mock, or an HTTPS base URL without credentials, query or fragment.")]),
  INVOICE_SERVICE_KEY: z.string().trim().min(1).optional().or(z.literal("")),
  DEMO_ROOM_CODE: demoCodeSchema,
  ANSWER_FOLLOWS: z.enum(["", "off", "on"]).default("off").transform(value => value || "off"),
  ANSWER_POSTMARK_SERVER_TOKEN: z.string().trim().default(""),
  ANSWER_EMAIL_FROM: z.email().or(z.literal("")).default(""),
  ANSWER_MAIL_TEST_ENABLED: z.enum(["", "0", "1"]).default("0"),
  /** Both absent disables delivery. A partial email setup fails validation. */
  RESEND_API_KEY: z.string().min(10).optional().or(z.literal("")),
  EMAIL_FROM: z.email().optional().or(z.literal("")),

  SUPABASE_URL: z.url(),
  /** The secret key. The browser never holds a Supabase key (`§ 1.4`). The
   *  publishable key sits one line above it in `.env.example`; swapped in, the
   *  app boots and `/health` stays green while every room 404s. */
  SUPABASE_SECRET_KEY: z.string().min(20).refine(value => !value.startsWith("sb_publishable_"), "This is the publishable key; use the secret key."),

  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: z.string().startsWith("pk_"),
  CLERK_SECRET_KEY: z.string().startsWith("sk_"),
  CLERK_WEBHOOK_SIGNING_SECRET: z.string().trim().default(""),
  CLERK_DELETION_NOTICE: z.enum(["", "off", "on"]).default("off"),

  /** Signs the anonymous participant cookie, so a forged one dies before it
   *  reaches the database (`§ 1.1` leaves the signing decision to the agent —
   *  we sign). */
  PARTICIPANT_COOKIE_SECRET: z.string().min(32),
  /** HMAC key for workspace API credentials. Rotation invalidates every token. */
  API_TOKEN_PEPPER: z.string().min(32),
  /** Jev through OpenRouter. Required in every environment (owner decision,
   * `2026-09-21`: "OpenRouter config is not optional"). It used to be optional
   * outside production, and that optionality had to be carried all the way to
   * the screen — an `aiAvailable` prop threaded through two pages and two
   * components, a disabled radio, a tooltip and a note. Requiring it here
   * deletes all of that: a configuration the app refuses to boot without is a
   * state no screen has to render. The e2e harness supplies
   * `test_fake_moderation_key`, which `moderationClassifier()` routes to the
   * deterministic classifier, so the gate never makes a real call. */
  OPENROUTER_API_KEY: z.string().min(10),

  /** Where a data-protection request reaches a human (`/privacy`). Optional
   *  because the registered postal address is always shown and is enough to
   *  reach the controller; a mailbox that does not exist would be worse than
   *  no mailbox at all, so this stays empty until one does. */
  NEXT_PUBLIC_LEGAL_CONTACT_EMAIL: z.email().optional().or(z.literal("")),

  /** Microsoft Clarity project id. Absent = no analytics script at all
   *  (`docs/integrations.md`). Clarity runs cookieless: see
   *  `src/components/Clarity.tsx`. */
  NEXT_PUBLIC_CLARITY_PROJECT_ID: z.string().optional().or(z.literal("")),
  /** Public numeric GCP project number; empty disables the Meet SDK only. */
  NEXT_PUBLIC_MEET_PROJECT_NUMBER: z.string().regex(/^\d+$/).optional().or(z.literal("")),
  /** Zoom dashboard secret. Empty/absent disables real Zoom host contexts. */
  ZOOM_CLIENT_SECRET: z.string().min(1).optional().or(z.literal("")),
  /** Explicit opt-in for one shared browser-test host; no Zoom secret needed. */
  ZOOM_TEST_HOST_ENABLED: z.enum(["", "0", "1"]).default("0"),
  /** Selects a validated proxy header. Empty selects Netlify's on Netlify only.
   *  Cloudflare requires a self-hosted origin reachable solely through its edge. */
  TRUSTED_CLIENT_IP_HEADER: z.enum(["", "x-nf-client-connection-ip", "cf-connecting-ip"]).default(""),
  /** The ChatGPT plugin at /api/chatgpt/mcp. Off unless "1". */
  CHATGPT_PLUGIN_ENABLED: z.enum(["", "0", "1"]).default("0"),
  /** "1" admits any caller to that endpoint, not only ChatGPT's published
   *  ranges: for testing locally with an MCP inspector, never in production. */
  CHATGPT_PLUGIN_ANY_CALLER: z.enum(["", "0", "1"]).default("0"),
  /** OpenAI's plugin domain-verification token, served as plain text at
   *  /.well-known/openai-apps-challenge. Empty answers 404. Not a secret. */
  OPENAI_APPS_CHALLENGE: z.string().trim().max(512).regex(/^\S*$/).default(""),
  /** Google OAuth web client for the Meet host's Sign in with Google (One Tap
   *  and the button, Google Identity Services). Public: it is in the page.
   *  Empty keeps the Meet panel's room-code picker. Needs `APP_URL`'s origin
   *  among the client's Authorized JavaScript origins; no redirect URI and no
   *  client secret (the pop-up flow that used `GOOGLE_OAUTH_CLIENT_SECRET` was
   *  removed on 2026-10-06, and a leftover value is ignored). */
  GOOGLE_OAUTH_CLIENT_ID: z.string().trim().max(256).regex(/^[A-Za-z0-9._-]*$/).default(""),
  /** Workspace HTTP deployment's authorization resource, not Meet's web
   * client. Empty pair disables Slides; a partial pair fails validation. */
  GOOGLE_SLIDES_OAUTH_CLIENT_ID: z.string().trim().max(256).regex(/^[A-Za-z0-9._-]*$/).default(""),
  GOOGLE_SLIDES_SERVICE_ACCOUNT_EMAIL: z.string().trim().pipe(z.email().or(z.literal(""))).default(""),
}).superRefine((value, context) => {
  const netlify = isNetlify(value);
  const loopback = isLoopbackUrl(value.APP_URL);
  const local = loopback && !netlify;
  const development = value.APP_ENVIRONMENT === "development";
  if (value.DEPLOY_PRIME_URL && !netlify) context.addIssue({ code: "custom", path: ["DEPLOY_PRIME_URL"], message: "Only Netlify preview and branch builds supply this origin. Set APP_URL to the public origin when self-hosting." });
  if (!local && (loopback || new URL(value.APP_URL).protocol !== "https:")) context.addIssue({ code: "custom", path: ["APP_URL"], message: "Use a public HTTPS origin for deployed sites. Loopback is reserved for local runs." });
  if (value.INVOICE_SERVICE_URL === "mock" && !local && !development) context.addIssue({ code: "custom", path: ["INVOICE_SERVICE_URL"], message: "Mock invoices are only available on a loopback APP_URL or with APP_ENVIRONMENT=development. Production requires an HTTPS service or explicit off." });
  if (value.INVOICE_SERVICE_URL === "off") {
    if (value.INVOICE_SERVICE_KEY) context.addIssue({ code: "custom", path: ["INVOICE_SERVICE_KEY"], message: "Leave empty when invoices are off." });
  } else if (value.INVOICE_SERVICE_URL !== "mock" && !value.INVOICE_SERVICE_KEY) {
    context.addIssue({ code: "custom", path: ["INVOICE_SERVICE_KEY"], message: "Required when using the HTTP invoice service." });
  }
  if (value.ZOOM_TEST_HOST_ENABLED === "1" && !local && !development) context.addIssue({ code: "custom", path: ["ZOOM_TEST_HOST_ENABLED"], message: "The shared Zoom test host requires a loopback APP_URL or APP_ENVIRONMENT=development. Production must keep it off." });
  if (value.OPENROUTER_API_KEY === FAKE_MODERATION_KEY && !local) context.addIssue({ code: "custom", path: ["OPENROUTER_API_KEY"], message: "The fake moderation classifier requires a local loopback APP_URL. Deployed sites require a real key." });
  if (value.TRUSTED_CLIENT_IP_HEADER === "cf-connecting-ip" && netlify) context.addIssue({ code: "custom", path: ["TRUSTED_CLIENT_IP_HEADER"], message: "Netlify only validates its own client-IP header. Leave this setting empty on Netlify." });
  if (value.TRUSTED_CLIENT_IP_HEADER === "x-nf-client-connection-ip" && !netlify) context.addIssue({ code: "custom", path: ["TRUSTED_CLIENT_IP_HEADER"], message: "The Netlify client-IP header can only be trusted on Netlify." });
  /* A test-only switch whose rule lived only in a comment and a docs row
     protected nothing: with it on, any caller claims any ChatGPT user's
     workspace and can spend the shared anonymous start budget. It now works
     only where the docs said it may, on a loopback APP_URL (the eval harness's
     `next start`). (`2026-11-07`, the saas-authorization and environments
     skills' adoption pass.) */
  if (value.CHATGPT_PLUGIN_ANY_CALLER === "1" && !local) context.addIssue({ code: "custom", path: ["CHATGPT_PLUGIN_ANY_CALLER"], message: "Only on a loopback APP_URL for local testing." });
  /* A secret in a NEXT_PUBLIC_ variable is shipped to every browser. The
     message names the variable, never the value. */
  for (const [name, raw] of Object.entries(value)) {
    if (name.startsWith("NEXT_PUBLIC_") && typeof raw === "string" && looksSecret(raw)) context.addIssue({ code: "custom", path: [name], message: "Holds a secret-shaped value; public variables reach every browser." });
  }
  if (!!value.RESEND_API_KEY !== !!value.EMAIL_FROM) context.addIssue({ code: "custom", path: ["EMAIL_FROM"], message: "Configure RESEND_API_KEY and EMAIL_FROM together." });
  if (!local && !development && value.ANSWER_FOLLOWS === "on" && !value.ANSWER_POSTMARK_SERVER_TOKEN) {
    context.addIssue({ code: "custom", path: ["ANSWER_FOLLOWS"], message: "Configure the Postmark pair before enabling answer follows in production." });
  }
  if (!!value.ANSWER_POSTMARK_SERVER_TOKEN !== !!value.ANSWER_EMAIL_FROM) context.addIssue({ code: "custom", path: ["ANSWER_EMAIL_FROM"], message: "Configure ANSWER_POSTMARK_SERVER_TOKEN and ANSWER_EMAIL_FROM together." });
  // Postmark's API test token validates mail without sending it.
  if (value.ANSWER_POSTMARK_SERVER_TOKEN.toUpperCase() === "POSTMARK_API_TEST") context.addIssue({ code: "custom", path: ["ANSWER_POSTMARK_SERVER_TOKEN"], message: "Use a sending server token." });
  if (value.ANSWER_MAIL_TEST_ENABLED === "1" && !local) context.addIssue({ code: "custom", path: ["ANSWER_MAIL_TEST_ENABLED"], message: "Fake answer delivery requires a local loopback APP_URL." });
  if (!!value.GOOGLE_SLIDES_OAUTH_CLIENT_ID !== !!value.GOOGLE_SLIDES_SERVICE_ACCOUNT_EMAIL) context.addIssue({ code: "custom", path: ["GOOGLE_SLIDES_SERVICE_ACCOUNT_EMAIL"], message: "Configure GOOGLE_SLIDES_OAUTH_CLIENT_ID and GOOGLE_SLIDES_SERVICE_ACCOUNT_EMAIL together." });
});

export function isNetlify(platform: Pick<ServerEnv, "NETLIFY">): boolean {
  return platform.NETLIFY === "true";
}

export function isFaultTestSite(config: Pick<ServerEnv, "NETLIFY" | "APP_URL" | "APP_ENVIRONMENT">): boolean {
  return (!isNetlify(config) && isLoopbackUrl(config.APP_URL)) ||
    (config.APP_ENVIRONMENT === "development" && new URL(config.APP_URL).origin === "https://preview.example.invalid");
}

const SENTRY_EU_DSN = /^https:\/\/[a-f0-9]{32}@o\d+\.ingest\.de\.sentry\.io\/[1-9]\d*$/;
const SENTRY_LOOPBACK_DSN = /^http:\/\/[a-f0-9]{32}@127\.0\.0\.1:[1-9]\d{0,4}\/[1-9]\d*$/;
let refusedDsnLogged = false;

/** Where server errors are reported, or "" for off. On only for the EU
 *  project's DSN (the privacy policy promises EU storage) or a loopback receiver
 *  on an entirely local run, and never on a preview or branch deploy, which
 *  shares its site's APP_URL. Any other DSN is off, with one warning naming the
 *  variable and never its value. Delivery, the privacy page and the test page
 *  all ask this one function. */
export function reportingDsn(config: Pick<ServerEnv, "SENTRY_DSN" | "NETLIFY" | "APP_URL" | "DEPLOY_PRIME_URL">): string {
  const dsn = config.SENTRY_DSN;
  if (!dsn) return "";
  const local = !isNetlify(config) && isLoopbackUrl(config.APP_URL);
  if (!(SENTRY_EU_DSN.test(dsn) || (local && SENTRY_LOOPBACK_DSN.test(dsn))) || !URL.canParse(dsn)) {
    if (!refusedDsnLogged) console.warn(JSON.stringify({ event: "env_setting_ignored", variable: "SENTRY_DSN" }));
    refusedDsnLogged = true;
    return "";
  }
  return config.DEPLOY_PRIME_URL ? "" : dsn;
}

/** The development fault page: reporting on, the switch exactly "1", a test site. */
export function faultTestEnabled(config: Pick<ServerEnv, "SENTRY_DSN" | "SENTRY_TEST_ENABLED" | "NETLIFY" | "APP_URL" |
  "APP_ENVIRONMENT" | "DEPLOY_PRIME_URL">): boolean {
  return config.SENTRY_TEST_ENABLED === "1" && !!reportingDsn(config) && isFaultTestSite(config);
}

export function isLoopbackUrl(url: string): boolean {
  try { return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname); }
  catch { return false; }
}

/** Secret shapes from the providers this product uses: Clerk and Stripe-style
 *  `sk_`, Supabase `sb_secret_`, Resend `re_`, OpenRouter `sk-or-`, PEM keys. */
export function looksSecret(value: string): boolean {
  return /^(sk_|sk-|sb_secret_|re_|whsec_)/.test(value.trim()) || value.includes("-----BEGIN");
}

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export class EnvError extends Error {}

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const parsed = serverEnvSchema.safeParse(source);
  if (parsed.success) return parsed.data;

  // The hand-rolled production-only check for OPENROUTER_API_KEY that used to
  // sit here is gone: the schema requires the key in every environment now, so
  // zod reports it like any other missing variable and there is one code path
  // instead of two. (`2026-09-21`.)
  const lines = parsed.error.issues
    .map((issue) => `  ${issue.path.join(".") || "(root)"} — ${issue.message}`)
    .join("\n");
  throw new EnvError(
    `AskOne refuses to boot on a partial configuration.\n${lines}\n` +
      `Every variable has a placeholder in .env.example and a row in docs/environment.md.`,
  );
}
