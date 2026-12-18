import nextConfig from "../../next.config";
import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/answer-stop/[token]/route";
import { stopHash, stopToken } from "@/lib/answer-mail/stop-token";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ db: () => ({ rpc }) }));
afterEach(() => vi.resetAllMocks());

const group = randomUUID();
const token = stopToken(group, "test-one");
const hash = stopHash(token);
const params = (value = token) => ({ params: Promise.resolve({ token: value }) });
const url = "https://example.test/api/answer-stop/" + token;
const field = "List-Unsubscribe=One-Click";
function post(body: BodyInit = field, value = token, type = "application/x-www-form-urlencoded") {
  return POST(new Request(url, { method: "POST", body,
    headers: body instanceof FormData ? {} : { "Content-Type": type } }), params(value));
}

it("uses canonical opaque bytes and binds a group to exactly one secret", () => {
  expect(token).toMatch(/^[\w-]{43}$/);
  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  expect(stopToken(group, "test-one")).toBe(token);
  expect(stopToken(group, "test-two")).not.toBe(token);
  expect(stopToken(randomUUID(), "test-one")).not.toBe(token);
  expect(token).not.toContain(group);
});

it("never looks up a scanner GET, a malformed token, a duplicate, a file or an oversized body", async () => {
  const page = await GET(new Request(url), params());
  expect(page.headers.get("content-security-policy")).toContain("form-action 'self'");
  expect(page.headers.get("referrer-policy")).toBe("no-referrer");
  const html = await page.text();
  expect(html).toContain("Stop all answer emails?");
  expect(html).not.toContain(token);
  expect(html).not.toMatch(/<script|clarity\.ms|<iframe/i);
  for (const bad of ["", group, token + "=", token.slice(1), "A".repeat(42) + "B", "x".repeat(42) + "/"]) {
    expect((await post(field, bad)).status).toBe(400);
    expect((await GET(new Request(url), params(bad))).status).toBe(400);
  }
  for (const bad of ["", field + "&a=b", field + "&" + field, "List-Unsubscribe=Yes"]) {
    expect((await post(bad)).status).toBe(400);
  }
  const file = new FormData();
  file.append("List-Unsubscribe", new Blob(["One-Click"]), "a");
  expect((await post(file)).status).toBe(400);
  expect((await post(field, token, "text/plain")).status).toBe(415);
  expect((await post(field + " ".repeat(4096))).status).toBe(413);
  expect(rpc).not.toHaveBeenCalled();
});

it("retries a group that grew, accepts either encoding and never logs or reports a database error", async () => {
  rpc.mockResolvedValueOnce({ error: { code: "40001" } }).mockResolvedValueOnce({ data: true })
    .mockResolvedValueOnce({ data: false }).mockRejectedValueOnce(new Error(token));
  const result = await post();
  expect(result.status).toBe(200);
  expect(await result.text()).toContain("Answer emails stopped");
  const form = new FormData();
  form.set("List-Unsubscribe", "One-Click");
  const repeat = await post(form);
  expect(repeat.status).toBe(200);
  expect(await repeat.text()).toContain("You’ve already stopped");
  const failure = await post();
  expect(failure.status).toBe(503);
  expect(await failure.text()).not.toContain(token);
  expect(rpc.mock.calls).toEqual(Array(4).fill(["stop_answer_mail", { p_stop_hash: hash }]));
  for (const response of [result, repeat, failure]) {
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
    expect(response.headers.has("set-cookie")).toBe(false);
  }
});

it("overrides the global referrer rule for Stop and excludes its URL from request logging", async () => {
  const rules = await nextConfig.headers!();
  const policies = rules.filter(rule => rule.source === "/:path*" || rule.source === "/api/answer-stop/:path*")
    .flatMap(rule => rule.headers.filter(header => header.key === "Referrer-Policy"));
  expect(policies.at(-1)?.value).toBe("no-referrer");
  const incoming = nextConfig.logging && nextConfig.logging.incomingRequests;
  expect(typeof incoming === "object" && incoming.ignore?.some(pattern => pattern.test(new URL(url).pathname))).toBe(true);
});
