import { afterEach, expect, it, vi } from "vitest";
import { sendClosingNotice } from "@/lib/answer-mail/closing-notice";
import { closingNotice } from "@/lib/answer-mail/content";
import { requestOrigin } from "@/lib/request";
import { HOST_MODERATE } from "@/lib/room-copy";

vi.mock("server-only", () => ({}));
const stubs = vi.hoisted(() => ({ rpc: vi.fn(), update: vi.fn(), email: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: stubs.rpc, from: () => ({ update: stubs.update }) }) }));
vi.mock("@/lib/organization-service", () => ({ verifiedEmail: stubs.email }));
vi.mock("@/lib/env", () => ({ env: () => ({
  APP_URL: "https://app.example.test", DEPLOY_PRIME_URL: "https://preview.example.test/path",
  ANSWER_FOLLOWS: "off", ANSWER_POSTMARK_SERVER_TOKEN: "scripted", ANSWER_EMAIL_FROM: "sender@example.test",
}) }));
vi.mock("next/headers", () => ({ headers: () => { throw new Error("never take a link from headers"); } }));

const close = {
  code: "TEAM45", name: "Team <Q&A>\r\n\u2028Meeting", workspaceId: "workspace", roomId: "room",
  closedAt: "2026-12-18T12:00:00Z", closer: "user_admin", hash: "hash",
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it.each([[1, false, "One person is"], [2, true, "2 people are"]] as const)(
  "addresses the closer privately for %i people with only configured links", (count, ready, who) => {
    const mail = closingNotice(close, count, ready, requestOrigin());
    expect(Object.keys(mail).sort()).toEqual(["HtmlBody", "Subject", "TextBody"]);
    expect(mail.Subject).toBe("People are waiting for your answers in Team <Q&A> Meeting");
    expect(mail.HtmlBody).toContain("Team &lt;Q&amp;A&gt; Meeting");
    expect(mail.HtmlBody).toContain("overflow-wrap:anywhere");
    expect(mail.HtmlBody).not.toContain("<Q&A>");
    for (const body of [mail.TextBody, mail.HtmlBody]) {
      expect(body).toContain(who + " waiting for answers by email in Team");
      expect(body).toContain("Look for “Wants an email answer” in Moderate, Answered and Earlier.");
      expect(body).toContain("Use Comment to write an answer. Mark answered alone sends nothing.");
      expect(body.includes("Some answers may already be ready to send.")).toBe(ready);
      expect(body).toContain(HOST_MODERATE);
      expect(body).toContain("How it works");
      expect(body.match(/https:[^"\s]+/g)).toEqual([
        "https://preview.example.test/rooms/TEAM45", "https://preview.example.test/docs/answers-by-email",
      ]);
      expect(body).not.toMatch(/user_admin|CSV|unsubscribe|answer-stop|Stop following|<img/i);
    }
  });

it("bounds a stalled Clerk lookup, records failure and suppresses a late POST", async () => {
  vi.useFakeTimers();
  const post = vi.fn();
  vi.stubGlobal("fetch", post);
  const id = "b9c1762e-f30b-4ce7-b985-d3badffba3bd";
  stubs.rpc.mockReturnValue({ abortSignal: () => ({ data: { id, people: 1, ready: false } }) });
  let resolve!: (value: string) => void;
  stubs.email.mockReturnValue(new Promise<string>(done => { resolve = done; }));
  const match = vi.fn(() => ({ abortSignal: () => ({ throwOnError: async () => {} }) }));
  stubs.update.mockReturnValue({ match });
  const result = sendClosingNotice(close);
  await vi.advanceTimersByTimeAsync(1999);
  expect(stubs.email).toHaveBeenCalledExactlyOnceWith(close.closer);
  expect(stubs.update).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await result;
  expect(stubs.update).toHaveBeenCalledExactlyOnceWith({ result: "failed", message_id: null });
  expect(match).toHaveBeenCalledExactlyOnceWith({ id, room_id: "room", kind: "reminder", result: "reserved" });
  resolve("late@example.test");
  await vi.advanceTimersByTimeAsync(1);
  expect(post).not.toHaveBeenCalled();
});

it("contains a claim failure before any lookup", async () => {
  stubs.rpc.mockImplementation(() => { throw new Error("offline"); });
  await expect(sendClosingNotice(close)).resolves.toBeUndefined();
  expect(stubs.email).not.toHaveBeenCalled();
});
