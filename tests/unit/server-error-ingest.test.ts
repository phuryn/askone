import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";
import { close } from "@sentry/node";
import { expect, it, vi } from "vitest";
import { onRequestError } from "@/instrumentation";

vi.mock("@/lib/env", () => ({
  env: () => ({ APP_URL: "http://localhost:3000", SENTRY_DSN: process.env.SENTRY_DSN }),
}));

// Use the pinned SDK and its real serializer. A transport upgrade that no
// longer passes the scrubbed event through by identity would lose every fault.
it("delivers only the scrubbed error to a loopback project before the hook resolves", async () => {
  const bodies: string[] = [];
  const receiver = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    bodies.push((req.headers["content-encoding"] === "gzip" ? gunzipSync(bytes) : bytes).toString());
    res.end("{}");
  });
  receiver.listen(0, "127.0.0.1");
  try {
    await once(receiver, "listening");
    const { port } = receiver.address() as AddressInfo;
    vi.stubEnv("SENTRY_DSN", "http://" + "a".repeat(32) + "@127.0.0.1:" + port + "/1");
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("COMMIT_REF", "c".repeat(40));
    const fault = Object.assign(new Error("Key (x)=(canary)"), {
      name: "PostgrestError", code: "23505", details: "canary",
      stack: "PostgrestError: canary\n    at canary (/var/task/.next/server/chunks/ssr/_0ldh9-96q0bwk._.js:1:1092)",
    });
    await onRequestError(fault, {
      method: "POST", path: "/h/canary?canary", headers: { cookie: "askone_visitor=canary", authorization: "canary" },
    }, { routeType: "action", routerKind: "App Router", routePath: "/h/[code]", revalidateReason: undefined });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toMatch(/canary|askone_visitor|127\.0\.0\.1|trace_id|server_name|breadcrumbs|query_string|contexts/);
    const lines = bodies[0].trim().split("\n").map(line => JSON.parse(line));
    expect(lines).toHaveLength(3);
    expect(lines[1]).toEqual({ type: "event" });
    expect(lines[2]).toMatchObject({
      transaction: "/h/[id]", environment: "development", release: "c".repeat(40),
      tags: { route: "/h/[id]", operation: "action", code: "23505" },
      exception: { values: [{ type: "PostgrestError", stacktrace: {
        frames: [{ filename: "server/chunks/ssr/_0ldh9-96q0bwk._.js", lineno: 1, colno: 1092 }],
      } }] },
    });
  } finally {
    await close(500);
    receiver.close();
    vi.unstubAllEnvs();
  }
});
