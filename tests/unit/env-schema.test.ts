import { describe, expect, it, vi } from "vitest";
import { EnvError, faultTestEnabled, isFaultTestSite, isNetlify, parseServerEnv, reportingDsn, serverEnvSchema } from "@/lib/env-schema";

/* `AGENTS.md § 1.4` — the app refuses to boot on a partial configuration.
   What this pins: the refusal, that it names what is missing, and the line
   between the variables without which there is no product and the ones whose
   absence only turns a feature off. */

const required = {
  APP_URL: "http://localhost:3000",
  INVOICE_SERVICE_URL: "mock",
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_SECRET_KEY: ["sb_", "secret_placeholder_for_unit_tests"].join(""),
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: ["pk_", "test_0123456789"].join(""),
  CLERK_SECRET_KEY: ["sk_", "test_0123456789"].join(""),
  PARTICIPANT_COOKIE_SECRET: "x".repeat(48),
  API_TOKEN_PEPPER: "unit-test-pepper-".repeat(3),
  // Required in every environment since 2026-09-21, not only production:
  // the screens no longer carry an "AI is unavailable" state, so the app
  // must refuse to boot rather than render a promise it cannot keep.
  OPENROUTER_API_KEY: "openrouter-placeholder-for-unit-tests",
};

/** Absent means "that feature is off", never "the app is broken": no Clarity
 *  id means no analytics script at all, and no contact address means the
 *  privacy page shows the registered postal one instead of inventing a
 *  mailbox (`prompts/007`). */
const optional = {
  SENTRY_DSN: "",
  SENTRY_TEST_ENABLED: "",
  NETLIFY: "",
  DEPLOY_PRIME_URL: "",
  APP_ENVIRONMENT: "",
  INVOICE_SERVICE_KEY: "",
  DEMO_ROOM_CODE: "DEMO23",
  CLERK_WEBHOOK_SIGNING_SECRET: "",
  CLERK_DELETION_NOTICE: "off",
  ANSWER_FOLLOWS: "on",
  ANSWER_POSTMARK_SERVER_TOKEN: "",
  ANSWER_EMAIL_FROM: "",
  ANSWER_MAIL_TEST_ENABLED: "1",
  RESEND_API_KEY: "",
  EMAIL_FROM: "",
  NEXT_PUBLIC_CLARITY_PROJECT_ID: "abcd1234",
  NEXT_PUBLIC_MEET_PROJECT_NUMBER: "123456789",
  ZOOM_CLIENT_SECRET: "zoom-test-dashboard-secret",
  ZOOM_TEST_HOST_ENABLED: "1",
  TRUSTED_CLIENT_IP_HEADER: "",
  CHATGPT_PLUGIN_ENABLED: "0",
  CHATGPT_PLUGIN_ANY_CALLER: "0",
  OPENAI_APPS_CHALLENGE: "abc123_DEF-456.xyz",
  GOOGLE_OAUTH_CLIENT_ID: "123-abc.apps.googleusercontent.com",
  GOOGLE_SLIDES_OAUTH_CLIENT_ID: "",
  GOOGLE_SLIDES_SERVICE_ACCOUNT_EMAIL: "",
  NEXT_PUBLIC_LEGAL_CONTACT_EMAIL: "privacy@example.com",
};

describe("the environment schema", () => {
  it("keeps the legal notice off independently of a configured webhook", () => {
    expect(parseServerEnv(required).CLERK_WEBHOOK_SIGNING_SECRET).toBe("");
    expect(parseServerEnv({ ...required, CLERK_WEBHOOK_SIGNING_SECRET: "fixture" }).CLERK_DELETION_NOTICE).toBe("off");
    expect(() => parseServerEnv({ ...required, CLERK_DELETION_NOTICE: "true" })).toThrow(/CLERK_DELETION_NOTICE/);
  });

  it("allows hosted diagnostics only at the marked development origin", () => {
    const config = { APP_URL: "https://preview.example.invalid", NETLIFY: "true", APP_ENVIRONMENT: "development" } as const;
    expect(isFaultTestSite(config)).toBe(true);
    expect(isFaultTestSite({ ...config, APP_ENVIRONMENT: "" })).toBe(false);
    expect(isFaultTestSite({ ...config, APP_URL: "https://example.test" })).toBe(false);
    expect(isFaultTestSite({ ...config, APP_URL: "http://localhost:3000" })).toBe(false);
  });
  // Rounds 91 and 92: a reporting setting never stops the site; one function decides.
  it("reports only to EU ingest, or a loopback receiver on a local run, and never from a preview", () => {
    const key = "a".repeat(32);
    const eu = `https://${key}@o12.ingest.de.sentry.io/123`;
    const local = `http://${key}@127.0.0.1:9154/1`;
    const onLaptop = { NETLIFY: "", APP_URL: "http://localhost:3000", DEPLOY_PRIME_URL: "" };
    const hosted = { NETLIFY: "true", APP_URL: "https://example.test", DEPLOY_PRIME_URL: "" };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(reportingDsn({ ...hosted, SENTRY_DSN: "" })).toBe("");
      expect(reportingDsn({ ...hosted, SENTRY_DSN: eu })).toBe(eu);
      expect(reportingDsn({ ...onLaptop, SENTRY_DSN: eu })).toBe(eu);
      expect(reportingDsn({ ...onLaptop, SENTRY_DSN: local })).toBe(local);
      expect(reportingDsn({ ...hosted, SENTRY_DSN: local })).toBe("");
      expect(reportingDsn({ ...hosted, SENTRY_DSN: eu, DEPLOY_PRIME_URL: "https://deploy-preview-7--example.netlify.app" })).toBe("");
      for (const dsn of ["bad", "https://example.com", eu.replace(".de.", ".us."), eu + "?q=x", eu + "#hash", ` ${eu}`,
        eu.replace(key, "key:secret"), eu.replace("123", "abc"), local.replace("9154", "99999")]) {
        expect(reportingDsn({ ...onLaptop, SENTRY_DSN: dsn })).toBe("");
      }
      expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
      for (const call of warn.mock.calls) expect(call).toEqual([JSON.stringify({ event: "env_setting_ignored", variable: "SENTRY_DSN" })]);
    } finally {
      warn.mockRestore();
    }
  });
  it("never refuses to boot on a reporting setting, and keeps the test page to the switch's exact value", () => {
    const key = "a".repeat(32);
    const local = `http://${key}@127.0.0.1:9154/1`;
    // Round 92: a loopback DSN copied to a hosted site together with a mistyped switch.
    const hosted = parseServerEnv({ ...required, APP_URL: "https://preview.example.test", APP_ENVIRONMENT: "development",
      INVOICE_SERVICE_URL: "mock", SENTRY_DSN: local, SENTRY_TEST_ENABLED: "true" });
    expect(hosted.SENTRY_DSN).toBe(local);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(reportingDsn(hosted)).toBe("");
      expect(faultTestEnabled(hosted)).toBe(false);
    } finally {
      warn.mockRestore();
    }
    const laptop = parseServerEnv({ ...required, SENTRY_DSN: local, SENTRY_TEST_ENABLED: "1" });
    expect(faultTestEnabled(laptop)).toBe(true);
    for (const SENTRY_TEST_ENABLED of ["", "0", "true", "yes", " 1"]) {
      expect(faultTestEnabled({ ...laptop, SENTRY_TEST_ENABLED })).toBe(false);
    }
    expect(faultTestEnabled({ ...laptop, SENTRY_DSN: "" })).toBe(false);
    // Every other variable still refuses to boot.
    expect(() => parseServerEnv({ ...required, SENTRY_DSN: "bad", CLERK_SECRET_KEY: "pk_x" })).toThrow(/CLERK_SECRET_KEY/);
  });
  it("requires a sending token and address together and limits fake mail to loopback", () => {
    const pair = { ANSWER_POSTMARK_SERVER_TOKEN: "server-token", ANSWER_EMAIL_FROM: "sender@example.test" };
    expect(parseServerEnv({ ...required, ...pair })).toMatchObject(pair);
    for (const change of [{ ANSWER_POSTMARK_SERVER_TOKEN: "" }, { ANSWER_EMAIL_FROM: "" },
      { ANSWER_EMAIL_FROM: "invalid" }, { ANSWER_POSTMARK_SERVER_TOKEN: " postmark_api_test " }]) {
      expect(() => parseServerEnv({ ...required, ...pair, ...change })).toThrow(/ANSWER_/);
    }
    const local = { ...required, ANSWER_MAIL_TEST_ENABLED: "1" };
    expect(parseServerEnv(local).ANSWER_MAIL_TEST_ENABLED).toBe("1");
    for (const APP_ENVIRONMENT of ["", "development"]) {
      expect(() => parseServerEnv({ ...local, APP_ENVIRONMENT, APP_URL: "https://example.test", INVOICE_SERVICE_URL: "off" }))
        .toThrow(/ANSWER_MAIL_TEST_ENABLED/);
    }
  });

  it("requires the Postmark pair on launch outside local and marked development", () => {
    const site = { ...required, APP_URL: "https://example.test", INVOICE_SERVICE_URL: "off", ANSWER_FOLLOWS: "on" };
    expect(() => parseServerEnv(site)).toThrow(/ANSWER_FOLLOWS/);
    expect(parseServerEnv({ ...site, APP_ENVIRONMENT: "development" }).ANSWER_FOLLOWS).toBe("on");
    expect(parseServerEnv({ ...site, ANSWER_FOLLOWS: "off" }).ANSWER_FOLLOWS).toBe("off");
    expect(parseServerEnv({ ...site, ANSWER_POSTMARK_SERVER_TOKEN: "server-token",
      ANSWER_EMAIL_FROM: "sender@example.test" }).ANSWER_FOLLOWS).toBe("on");
  });

  it("only enables Answers by email with an explicit on", () => {
    for (const value of [undefined, "", "off", "on"]) {
      expect(parseServerEnv({ ...required, ANSWER_FOLLOWS: value }).ANSWER_FOLLOWS).toBe(value || "off");
    }
    expect(() => parseServerEnv({ ...required, ANSWER_FOLLOWS: "true" })).toThrow(/ANSWER_FOLLOWS/);
  });

  it("recognizes only the build marker as Netlify", () => {
    const deployed = { ...required, APP_URL: "https://questions.example.test", INVOICE_SERVICE_URL: "off" };
    const unrelated = { ...deployed, NETLIFY: "", SITE_ID: "another-service" };
    expect(isNetlify(parseServerEnv(unrelated))).toBe(false);
    expect(isNetlify(parseServerEnv({ ...deployed, NETLIFY: "true" }))).toBe(true);
  });

  it("requires explicit invoice selection, HTTPS/key for HTTP and refuses a deployed mock", () => {
    expect(() => parseServerEnv({ ...required, INVOICE_SERVICE_URL: undefined })).toThrow(/INVOICE_SERVICE_URL/);
    expect(() => parseServerEnv({ ...required, INVOICE_SERVICE_URL: "typo" })).toThrow(EnvError);
    expect(parseServerEnv(required).INVOICE_SERVICE_URL).toBe("mock");
    expect(() => parseServerEnv({ ...required, APP_URL: "https://askone.org" })).toThrow(/INVOICE_SERVICE_URL/);
    expect(() => parseServerEnv({ ...required, INVOICE_SERVICE_URL: "http://invoices.example.test" })).toThrow(/INVOICE_SERVICE_URL/);
    expect(() => parseServerEnv({ ...required, INVOICE_SERVICE_URL: "https://invoices.example.test" })).toThrow(/INVOICE_SERVICE_KEY/);
    expect(parseServerEnv({ ...required, APP_URL: "https://askone.org", INVOICE_SERVICE_URL: "https://invoices.example.test", INVOICE_SERVICE_KEY: "unit-app-key" }).INVOICE_SERVICE_URL).toBe("https://invoices.example.test");
  });
  it("admits the invoice mock on a hosted address only for a named development deployment", () => {
    const hosted = { ...required, APP_URL: "https://preview.example.test" };
    expect(parseServerEnv(required).APP_ENVIRONMENT).toBe("");
    expect(() => parseServerEnv(hosted)).toThrow(/INVOICE_SERVICE_URL/);
    expect(() => parseServerEnv({ ...hosted, APP_ENVIRONMENT: "" })).toThrow(/INVOICE_SERVICE_URL/);
    expect(parseServerEnv({ ...hosted, APP_ENVIRONMENT: "development" }).INVOICE_SERVICE_URL).toBe("mock");
    expect(() => parseServerEnv({ ...hosted, APP_ENVIRONMENT: "production" })).toThrow(/APP_ENVIRONMENT/);
    expect(() => parseServerEnv({ ...hosted, APP_ENVIRONMENT: "dev" })).toThrow(/APP_ENVIRONMENT/);
  });
  it("leaves the real Zoom context secret optional", () => {
    expect(parseServerEnv(required).ZOOM_CLIENT_SECRET).toBeUndefined();
    expect(parseServerEnv({ ...required, ZOOM_CLIENT_SECRET: "" }).ZOOM_CLIENT_SECRET).toBe("");
    expect(parseServerEnv({ ...required, ZOOM_CLIENT_SECRET: "zoom-test-dashboard-secret" }).ZOOM_CLIENT_SECRET).toBe("zoom-test-dashboard-secret");
  });
  it.each([
    { APP_URL: "https://qa.example.test", APP_ENVIRONMENT: "" },
    { APP_URL: "https://dev.example.test", APP_ENVIRONMENT: "development" },
    { APP_URL: "http://localhost:3000", APP_ENVIRONMENT: "" },
  ])("accepts explicit invoice off without a key on $APP_URL", deployment => {
    for (const INVOICE_SERVICE_KEY of [undefined, ""]) {
      expect(parseServerEnv({ ...required, ...deployment, INVOICE_SERVICE_URL: "off", INVOICE_SERVICE_KEY })
        .INVOICE_SERVICE_URL).toBe("off");
    }
  });
  it.each([undefined, ""])("still refuses a production invoice URL of %j", INVOICE_SERVICE_URL => {
    expect(() => parseServerEnv({ ...required, APP_URL: "https://askone.org", INVOICE_SERVICE_URL }))
      .toThrow(/INVOICE_SERVICE_URL/);
  });
  it("rejects a leftover invoice key with off and preserves mock's existing key handling", () => {
    const INVOICE_SERVICE_KEY = "unused-unit-key";
    expect(() => parseServerEnv({ ...required, INVOICE_SERVICE_URL: "off", INVOICE_SERVICE_KEY }))
      .toThrow(/INVOICE_SERVICE_KEY/);
    expect(parseServerEnv({ ...required, INVOICE_SERVICE_KEY }).INVOICE_SERVICE_KEY).toBe(INVOICE_SERVICE_KEY);
  });
  it("defaults the shared test host off and requires an explicit 1 to enable it", () => {
    expect(parseServerEnv(required).ZOOM_TEST_HOST_ENABLED).toBe("0");
    for (const value of ["", "0", "1"]) {
      expect(parseServerEnv({ ...required, ZOOM_TEST_HOST_ENABLED: value }).ZOOM_TEST_HOST_ENABLED).toBe(value);
    }
    expect(parseServerEnv({ ...required, ZOOM_CLIENT_SECRET: "", ZOOM_TEST_HOST_ENABLED: "1" }).ZOOM_TEST_HOST_ENABLED).toBe("1");
    for (const value of ["true", "false", "2", "test-host"]) {
      expect(() => parseServerEnv({ ...required, ZOOM_TEST_HOST_ENABLED: value })).toThrow(/ZOOM_TEST_HOST_ENABLED/);
    }
  });
  it("refuses the shared test host in production and preserves hosted development", () => {
    const deployed = { ...required, APP_URL: "https://askone.org", ZOOM_TEST_HOST_ENABLED: "1",
      INVOICE_SERVICE_URL: "https://invoices.example.test", INVOICE_SERVICE_KEY: "unit-key" };
    expect(() => parseServerEnv(deployed)).toThrow(/ZOOM_TEST_HOST_ENABLED.*loopback.*development/);
    expect(parseServerEnv({ ...deployed, APP_URL: "https://preview.example.test", APP_ENVIRONMENT: "development" })
      .ZOOM_TEST_HOST_ENABLED).toBe("1");
  });
  it("allows fake moderation on loopback only, and keeps the key out of the error", () => {
    const fake = { ...required, OPENROUTER_API_KEY: "test_fake_moderation_key" };
    expect(parseServerEnv(fake).OPENROUTER_API_KEY).toBe(fake.OPENROUTER_API_KEY);
    const readConfiguredKey = () => parseServerEnv({ ...fake, APP_URL: "https://preview.example.test", APP_ENVIRONMENT: "development" });
    expect(readConfiguredKey).toThrow(/OPENROUTER_API_KEY.*loopback/);
    expect(readConfiguredKey).not.toThrow(fake.OPENROUTER_API_KEY);
  });
  it("requires HTTPS for a deployed public origin", () => {
    expect(() => parseServerEnv({ ...required, APP_URL: "http://preview.example.test", APP_ENVIRONMENT: "development" }))
      .toThrow(/APP_URL.*HTTPS/);
    for (const APP_URL of ["bad", "file:///tmp", "https://askone.test/path", "https://askone.test/?q=1"]) {
      expect(() => parseServerEnv({ ...required, APP_URL })).toThrow(/APP_URL/);
    }
    expect(() => parseServerEnv({ ...required, NETLIFY: "true" })).toThrow(/APP_URL.*HTTPS/);
  });
  it("refuses Cloudflare's header on Netlify", () => {
    const deployed = { ...required, NETLIFY: "true", APP_URL: "https://preview.example.test", APP_ENVIRONMENT: "development" };
    expect(() => parseServerEnv({ ...deployed, TRUSTED_CLIENT_IP_HEADER: "cf-connecting-ip" }))
      .toThrow(/TRUSTED_CLIENT_IP_HEADER.*Netlify/);
  });
  it("only accepts an HTTPS preview address on Netlify", () => {
    const deploy = { ...required, APP_URL: "https://askone.org", APP_ENVIRONMENT: "development",
      DEPLOY_PRIME_URL: "https://deploy-preview.example.test" };
    expect(() => parseServerEnv(deploy)).toThrow(/DEPLOY_PRIME_URL/);
    expect(() => parseServerEnv({ ...deploy, NETLIFY: "true", DEPLOY_PRIME_URL: "http://deploy-preview.example.test" }))
      .toThrow(/DEPLOY_PRIME_URL/);
    expect(parseServerEnv({ ...deploy, NETLIFY: "true" }).DEPLOY_PRIME_URL).toBe(deploy.DEPLOY_PRIME_URL);
  });
  it("trusts only Netlify's or Cloudflare's client-IP header, never a forwarded one", () => {
    expect(parseServerEnv(required).TRUSTED_CLIENT_IP_HEADER).toBe("");
    expect(parseServerEnv({ ...required, TRUSTED_CLIENT_IP_HEADER: "cf-connecting-ip" }).TRUSTED_CLIENT_IP_HEADER).toBe("cf-connecting-ip");
    const deployed = { ...required, APP_URL: "https://questions.example.test", APP_ENVIRONMENT: "development" };
    expect(parseServerEnv({ ...deployed, TRUSTED_CLIENT_IP_HEADER: "cf-connecting-ip" }).TRUSTED_CLIENT_IP_HEADER).toBe("cf-connecting-ip");
    expect(() => parseServerEnv({ ...deployed, TRUSTED_CLIENT_IP_HEADER: "x-nf-client-connection-ip" })).toThrow(/TRUSTED_CLIENT_IP_HEADER.*Netlify/);
    expect(parseServerEnv({ ...deployed, NETLIFY: "true", TRUSTED_CLIENT_IP_HEADER: "x-nf-client-connection-ip" })
      .TRUSTED_CLIENT_IP_HEADER).toBe("x-nf-client-connection-ip");
    for (const value of ["x-forwarded-for", "x-real-ip", "true-client-ip"]) {
      expect(() => parseServerEnv({ ...required, TRUSTED_CLIENT_IP_HEADER: value })).toThrow(/TRUSTED_CLIENT_IP_HEADER/);
    }
  });
  it("requires a numeric Meet project number when configured", () => {
    expect(parseServerEnv({ ...required, NEXT_PUBLIC_MEET_PROJECT_NUMBER: "123456789" }).NEXT_PUBLIC_MEET_PROJECT_NUMBER).toBe("123456789");
    expect(() => parseServerEnv({ ...required, NEXT_PUBLIC_MEET_PROJECT_NUMBER: "askone-project" })).toThrow(EnvError);
  });
  it("accepts a complete configuration", () => {
    expect(parseServerEnv(required).APP_URL).toBe("http://localhost:3000");
  });

  it("accepts the optional variables when they are there", () => {
    const parsed = parseServerEnv({ ...required, ...optional });
    expect(parsed.NEXT_PUBLIC_CLARITY_PROJECT_ID).toBe("abcd1234");
    expect(parsed.NEXT_PUBLIC_LEGAL_CONTACT_EMAIL).toBe("privacy@example.com");
  });

  it("boots without them, and without the features they carry", () => {
    for (const key of Object.keys(optional)) {
      expect(() => parseServerEnv({ ...required, ...optional, [key]: undefined }), key).not.toThrow();
      // Empty is how a `.env` file spells "not configured yet".
      expect(() => parseServerEnv({ ...required, ...optional, [key]: "" }), key).not.toThrow();
    }
  });

  it("takes the Meet sign-in's public Google client ID alone, and ignores the retired client secret", () => {
    // Google Identity Services needs no secret (2026-10-06). Production still
    // carries the old one until the owner deletes it; it must not stop a boot.
    const parsed = parseServerEnv({ ...required, GOOGLE_OAUTH_CLIENT_ID: "123-abc.apps.googleusercontent.com", GOOGLE_OAUTH_CLIENT_SECRET: "left-over" });
    expect(parsed.GOOGLE_OAUTH_CLIENT_ID).toBe("123-abc.apps.googleusercontent.com");
    expect(parsed).not.toHaveProperty("GOOGLE_OAUTH_CLIENT_SECRET");
    expect(parseServerEnv({ ...required, GOOGLE_OAUTH_CLIENT_ID: "  123-abc.apps.googleusercontent.com " }).GOOGLE_OAUTH_CLIENT_ID).toBe("123-abc.apps.googleusercontent.com");
    // It reaches the page, so nothing but a client ID's characters.
    for (const value of ["123 abc", "x\"><script>", "id;evil"]) {
      expect(() => parseServerEnv({ ...required, GOOGLE_OAUTH_CLIENT_ID: value }), value).toThrow(/GOOGLE_OAUTH_CLIENT_ID/);
    }
  });

  it("requires OpenRouter in every environment, not only production", () => {
    // The owner's decision on 2026-09-21. The receipt for pinning it in both
    // directions: while the key was production-only, a development boot fell
    // through to the deterministic classifier behind a UI that offered AI
    // moderation, and nothing said so.
    for (const mode of ["development", "test", "production"]) {
      expect(() => parseServerEnv({ ...required, NODE_ENV: mode, OPENROUTER_API_KEY: undefined }), mode)
        .toThrow(/OPENROUTER_API_KEY/);
      expect(() => parseServerEnv({ ...required, NODE_ENV: mode, OPENROUTER_API_KEY: "" }), mode)
        .toThrow(/OPENROUTER_API_KEY/);
      expect(() => parseServerEnv({ ...required, NODE_ENV: mode }), mode).not.toThrow();
    }
  });

  it("enables Slides only with its add-on OAuth client and deployment service account together", () => {
    const slides = { GOOGLE_SLIDES_OAUTH_CLIENT_ID: "123-slides.apps.googleusercontent.com",
      GOOGLE_SLIDES_SERVICE_ACCOUNT_EMAIL: "slides-deployment@example.iam.gserviceaccount.com" };
    const off = parseServerEnv(required);
    expect(off.GOOGLE_SLIDES_OAUTH_CLIENT_ID).toBe("");
    expect(off.GOOGLE_SLIDES_SERVICE_ACCOUNT_EMAIL).toBe("");
    expect(parseServerEnv({ ...required, ...slides })).toMatchObject(slides);
    expect(parseServerEnv({ ...required, GOOGLE_SLIDES_OAUTH_CLIENT_ID: "", GOOGLE_SLIDES_SERVICE_ACCOUNT_EMAIL: "" }))
      .toMatchObject({ GOOGLE_SLIDES_OAUTH_CLIENT_ID: "", GOOGLE_SLIDES_SERVICE_ACCOUNT_EMAIL: "" });
    for (const key of Object.keys(slides)) {
      for (const value of [undefined, ""]) {
        expect(() => parseServerEnv({ ...required, ...slides, [key]: value }), key).toThrow(/Configure GOOGLE_SLIDES_OAUTH_CLIENT_ID and GOOGLE_SLIDES_SERVICE_ACCOUNT_EMAIL together/);
      }
    }
    for (const value of ["client with spaces", "x\"><script>"]) {
      expect(() => parseServerEnv({ ...required, ...slides, GOOGLE_SLIDES_OAUTH_CLIENT_ID: value })).toThrow(/GOOGLE_SLIDES_OAUTH_CLIENT_ID/);
    }
    expect(() => parseServerEnv({ ...required, ...slides, GOOGLE_SLIDES_SERVICE_ACCOUNT_EMAIL: "not an email" }))
      .toThrow(/GOOGLE_SLIDES_SERVICE_ACCOUNT_EMAIL/);
  });

  it("refuses to boot when a required variable is missing, and names it", () => {
    for (const key of Object.keys(required)) {
      const partial = { ...required, [key]: undefined };
      expect(() => parseServerEnv(partial), key).toThrow(EnvError);
      try {
        parseServerEnv(partial);
      } catch (error) {
        expect((error as Error).message).toContain(key);
      }
    }
  });

  it("refuses a variable that is present but empty", () => {
    expect(() => parseServerEnv({ ...required, PARTICIPANT_COOKIE_SECRET: "" })).toThrow(EnvError);
  });

  it("requires at least 32 characters for the API token pepper", () => {
    expect(() => parseServerEnv({ ...required, API_TOKEN_PEPPER: "x".repeat(31) })).toThrow(EnvError);
    expect(() => parseServerEnv({ ...required, API_TOKEN_PEPPER: "x".repeat(32) })).not.toThrow();
  });

  it("refuses keys from the wrong provider", () => {
    expect(() => parseServerEnv({ ...required, CLERK_SECRET_KEY: ["pk_", "test_0123456789"].join("") })).toThrow(
      EnvError,
    );
  });

  it("refuses a contact address that is not an address", () => {
    expect(() =>
      parseServerEnv({ ...required, NEXT_PUBLIC_LEGAL_CONTACT_EMAIL: "write to us" }),
    ).toThrow(EnvError);
  });

  it("requires the email key and verified sender together", () => {
    expect(() => parseServerEnv({ ...required, RESEND_API_KEY: "re_test_12345" })).toThrow(EnvError);
    expect(() => parseServerEnv({ ...required, EMAIL_FROM: "qa@example.com" })).toThrow(EnvError);
    expect(() => parseServerEnv({ ...required, RESEND_API_KEY: "re_test_12345", EMAIL_FROM: "qa@example.com" })).not.toThrow();
  });

  it("covers every variable the app reads, and no others", () => {
    expect(Object.keys(serverEnvSchema.shape).sort()).toEqual(
      [...Object.keys(required), ...Object.keys(optional)].sort(),
    );
  });

  // 2026-11-07, the adoption pass of the saas-authorization and environments skills.
  it("admits the ChatGPT any-caller test mode only on a loopback APP_URL", () => {
    expect(parseServerEnv({ ...required, CHATGPT_PLUGIN_ANY_CALLER: "1" }).CHATGPT_PLUGIN_ANY_CALLER).toBe("1");
    expect(parseServerEnv({ ...required, APP_URL: "http://127.0.0.1:3101", CHATGPT_PLUGIN_ANY_CALLER: "1" }).CHATGPT_PLUGIN_ANY_CALLER).toBe("1");
    for (const APP_URL of ["https://askone.org", "https://preview.example.test", "https://localhost.example.com"]) {
      expect(() => parseServerEnv({ ...required, APP_URL, CHATGPT_PLUGIN_ANY_CALLER: "1" })).toThrow(/CHATGPT_PLUGIN_ANY_CALLER/);
      expect(parseServerEnv({ ...required, APP_URL, INVOICE_SERVICE_URL: "https://invoices.example.test", INVOICE_SERVICE_KEY: "unit-key", CHATGPT_PLUGIN_ANY_CALLER: "0" }).CHATGPT_PLUGIN_ANY_CALLER).toBe("0");
    }
  });

  it("refuses the publishable Supabase key where the secret key belongs", () => {
    expect(() => parseServerEnv({ ...required, SUPABASE_SECRET_KEY: ["sb_", "publishable_0123456789abcdef"].join("") })).toThrow(/SUPABASE_SECRET_KEY/);
  });

  it("refuses a secret-shaped value in a public variable without echoing it", () => {
    for (const secret of [["sk_", "live_0123456789abcdef"].join(""), ["sb_", "secret_0123456789abcdef"].join(""), "sk-or-v1-0123456789", "re_0123456789", ["---", "--BEGIN PRIVATE KEY-----"].join("")]) {
      let message = "";
      try { parseServerEnv({ ...required, NEXT_PUBLIC_CLARITY_PROJECT_ID: secret }); } catch (error) { message = String(error); }
      expect(message).toMatch(/NEXT_PUBLIC_CLARITY_PROJECT_ID/);
      expect(message).not.toContain(secret);
    }
    expect(parseServerEnv({ ...required, NEXT_PUBLIC_CLARITY_PROJECT_ID: "fixtureid" }).NEXT_PUBLIC_CLARITY_PROJECT_ID).toBe("fixtureid");
  });
});
