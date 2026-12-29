import { WebSocket } from "ws";
import { vi } from "vitest";

vi.mock("server-only", () => ({}));
process.env.SENTRY_DSN = "";
process.env.SENTRY_TEST_ENABLED = "";

// Override the environment before importing app code. Tests never inherit a sending server.
process.env.ANSWER_POSTMARK_SERVER_TOKEN = "";
process.env.ANSWER_EMAIL_FROM = "";
process.env.ANSWER_MAIL_TEST_ENABLED = "1";
process.env.CLERK_WEBHOOK_SIGNING_SECRET = "";
process.env.CLERK_DELETION_NOTICE = "off";

/* The harness supplies a global the runtime has and bare
   Node 20 does not: `supabase-js` builds a Realtime client on construction and
   wants a `WebSocket`. Next's server provides one, `node` does not until 22.
   We never open a socket in a test — this only lets the client be built. */

if (typeof globalThis.WebSocket === "undefined") {
  (globalThis as { WebSocket?: unknown }).WebSocket = WebSocket;
}
