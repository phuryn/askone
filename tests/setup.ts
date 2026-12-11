import { WebSocket } from "ws";

/* The harness supplies a global the runtime has and bare
   Node 20 does not: `supabase-js` builds a Realtime client on construction and
   wants a `WebSocket`. Next's server provides one, `node` does not until 22.
   We never open a socket in a test — this only lets the client be built. */

if (typeof globalThis.WebSocket === "undefined") {
  (globalThis as { WebSocket?: unknown }).WebSocket = WebSocket;
}
