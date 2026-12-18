import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { PostmarkTransport } from "@/lib/answer-mail/postmark";
import { MAIL_RULE, MAIL_RULE_STRONG, answerDigest } from "@/lib/answer-mail/digest";
import type { AnswerMessage } from "@/lib/answer-mail/transport";

vi.mock("server-only", () => ({}));
const email = vi.hoisted(() => vi.fn());
vi.mock("@/lib/organization-service", () => ({ verifiedEmail: email }));
const request = vi.fn<typeof fetch>();
const transport = new PostmarkTransport("unit-token", "sender@example.test", request);
const live = "https://example.test/r/ABCDEF";
const url = live + "?view=answered";
const message: AnswerMessage = {
  stopUrl: "https://example.test/api/answer-stop/" + "A".repeat(43),
  sendId: "attempt", accountId: "user_only", room: { name: "Team <Q&A>\r\nMeeting", code: "ABCDEF" },
  questions: [
    { id: "q1", question: "<script>'&", answer: 'A "reply" </p>', url: live },
    { id: "q2", question: "Second", answer: "Friday", url },
  ],
  answered: { count: 3, url },
};
const signal = new AbortController().signal;
beforeEach(() => {
  request.mockReset();
  email.mockReset().mockResolvedValue("reader@example.test");
});

it.each(["reader+clerk_test@example.test", "Reader+Clerk_Test@gmail.com", "a+b+clerk_test@example.test"])(
  "never emails %s: Clerk's test mode verifies it with a fixed code, so it proves no mailbox",
  async address => {
    email.mockResolvedValue(address);
    const authorize = vi.fn(async () => true);
    expect(await transport.send(message, signal, authorize)).toEqual({ result: "missing" });
    expect(authorize).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  },
);

it("posts a single private, untracked transactional digest with only the attempt id as metadata", async () => {
  request.mockResolvedValue(Response.json({ ErrorCode: 0, MessageID: "mail-id" }));
  expect(await transport.send(message, signal, async () => true)).toEqual({ result: "accepted", messageId: "mail-id" });
  expect(email).toHaveBeenCalledExactlyOnceWith("user_only");
  expect(request).toHaveBeenCalledExactlyOnceWith("https://api.postmarkapp.com/email", {
    method: "POST", cache: "no-store", redirect: "error", signal,
    headers: { Accept: "application/json", "Content-Type": "application/json", "X-Postmark-Server-Token": "unit-token" },
    body: expect.any(String),
  });
  const body = JSON.parse(String(request.mock.calls[0][1]!.body));
  expect(body).toEqual({
    From: "AskOne <sender@example.test>", To: "reader@example.test", Subject: "Your answers from Team <Q&A> Meeting",
    TextBody: expect.any(String), HtmlBody: expect.any(String), MessageStream: "outbound",
    Headers: [
      { Name: "List-Unsubscribe", Value: "<" + message.stopUrl + ">" },
      { Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" },
    ],
    TrackOpens: false, TrackLinks: "None", Metadata: { send_id: "attempt" },
  });
  expect(body.TextBody).toContain('“<script>\'&”\nFrom the host:\nA "reply" </p>');
  expect(body.HtmlBody).toContain("&lt;script&gt;&#39;&amp;");
  expect(body.HtmlBody).toContain("Team &lt;Q&amp;A&gt;");
  expect(body.HtmlBody).toContain("&quot;reply&quot; &lt;/p&gt;");
  expect(body.HtmlBody).not.toContain("<script>");
  for (const part of [body.TextBody, body.HtmlBody]) {
    expect(part).toContain("Friday");
    expect(part.match(/From the host/g)).toHaveLength(2);
    expect(part).not.toContain("No written answer");
    expect(part).toContain("Stop all answer emails");
    expect(part).toContain(message.stopUrl);
    expect(part).toContain("See all 3 answered questions in this room");
    expect(part.indexOf(live)).toBeLessThan(part.indexOf("Second"));
    expect(part.indexOf(url)).toBeGreaterThan(part.indexOf("Second"));
    expect(part).not.toContain("user_only");
  }
});

it("uses the light email tokens from the kit", () => {
  const tokens = readFileSync("design/tokens.css", "utf8");
  const { HtmlBody } = answerDigest(message);
  for (const [name, value] of Object.entries({ panel: "#FFFFFF", text: "#1C1626", mute: "#655D74", "amber-text": "#8A5A00",
    "measure-survey": "600px", "fs-body": "14.5px", "lh-body": "1.45", "fs-display-xs": "17px", "fs-caption": "13px" })) {
    expect(tokens).toMatch(new RegExp("--" + name + ":\\s*" + value.replace(".", "\\.") + ";"));
    expect(HtmlBody).toContain(value);
  }
});

it("composites the rules from the light line tokens over the panel", () => {
  const tokens = readFileSync("design/tokens.css", "utf8");
  expect(tokens).toMatch(/--line: rgba\(28, 22, 38, \.10\);/);
  expect(tokens).toMatch(/--line-strong: rgba\(28, 22, 38, \.50\);/);
  const over = (a: number) => "#" + [28, 22, 38].map(c => Math.round(255 + (c - 255) * a).toString(16).padStart(2, "0")).join("").toUpperCase();
  expect(MAIL_RULE).toBe(over(0.1));
  expect(MAIL_RULE_STRONG).toBe(over(0.5));
});

it("keeps a long written answer as typed beside the rule, and rules off each question", () => {
  const long = "Yes it depends on what you meant\nWhen you’ve answered, choose Send.\n- One\n- Two";
  const questions = [{ ...message.questions[0], answer: long }, message.questions[1], { ...message.questions[0], id: "q3", question: "Third" }];
  const { TextBody, HtmlBody } = answerDigest({ ...message, questions });
  expect(HtmlBody.split(`border-bottom:1px solid ${MAIL_RULE}`)).toHaveLength(questions.length + 1);
  expect(TextBody.split("————————————")).toHaveLength(questions.length + 1);
  expect(HtmlBody).toContain(`<td style="padding:0 0 0 12px;border-left:2px solid ${MAIL_RULE_STRONG}">`);
  // Outlook for Windows ignores pre-wrap and a div's or hr's borders: breaks are <br>, rules are cells.
  expect(HtmlBody).not.toMatch(/pre-wrap|<hr|<div style="[^"]*border/);
  expect(HtmlBody).toContain(">From the host</p><p style=\"margin:0\">Yes it depends on what you meant<br>When you’ve answered, choose Send.<br>- One<br>- Two</p>");
  expect(TextBody).toContain("“<script>'&”\nFrom the host:\n" + long);
  expect(TextBody).not.toContain("“" + long);
  expect(HtmlBody.match(/From the host/g)).toHaveLength(questions.length);
  const one = answerDigest({ ...message, questions: [message.questions[1]], answered: null });
  expect(one.HtmlBody).not.toContain(MAIL_RULE);
  expect(one.HtmlBody).toContain("From the host");
});

it("keeps an answer's indentation and repeated spaces in HTML without pre-wrap", () => {
  const answer = "Steps:\n  - nested item\n    - deeper\nTwo  spaces and one space";
  const { TextBody, HtmlBody } = answerDigest({ ...message, questions: [{ ...message.questions[0], answer }] });
  expect(HtmlBody).toContain("Steps:<br>&nbsp;&nbsp;- nested item<br>&nbsp;&nbsp;&nbsp;&nbsp;- deeper<br>Two&nbsp;&nbsp;spaces and one space");
  expect(HtmlBody).not.toMatch(/pre-wrap/);
  expect(TextBody).toContain(answer);
});

it("omits an empty Answered view and handles a single public answer", () => {
  for (const count of [0, 1]) {
    const { TextBody, HtmlBody } = answerDigest({ ...message, questions: [message.questions[0]], answered: count ? { count, url } : null });
    for (const part of [TextBody, HtmlBody]) {
      expect(part).toContain("an answer to your question");
      expect(part.includes(url)).toBe(Boolean(count));
      expect(part.includes("See the answered question in this room")).toBe(Boolean(count));
      expect(part).toContain("See the comment in Live");
    }
  }
});

it.each([
  [401, 10, "configuration"], [422, 400, "configuration"], [422, 401, "configuration"],
  [422, 405, "configuration"], [422, 412, "configuration"], [422, 413, "configuration"],
  [422, 422, "configuration"], [422, 1235, "configuration"], [422, 1236, "configuration"],
  [422, 1480, "configuration"], [422, 406, "inactive"], [422, 300, "refused"],
  [422, 403, "refused"], [429, 0, "failed"], [500, 101, "failed"], [503, 100, "failed"],
  [200, 0, "failed"], [200, 406, "failed"], [503, 406, "failed"],
] as const)("maps HTTP %i with code %i to %s without provider text", async (status, ErrorCode, result) => {
  request.mockResolvedValue(Response.json({ ErrorCode, Message: "private" }, { status }));
  expect(await transport.send(message, signal, async () => true)).toEqual({ result });
});

it("does not post after a late lookup, a transport error or a multiple-address value", async () => {
  const abort = new AbortController();
  const work = transport.send(message, abort.signal, async () => true);
  abort.abort();
  expect(await work).toEqual({ result: "failed" });
  email.mockRejectedValueOnce({ status: 429 });
  expect(await transport.send(message, signal, async () => true)).toEqual({ result: "failed" });
  email.mockResolvedValueOnce("a@example.test,b@example.test");
  expect(await transport.send(message, signal, async () => true)).toEqual({ result: "refused" });
  expect(request).not.toHaveBeenCalled();
});

it("checks for Stop after resolving Clerk and before any Postmark call", async () => {
  const authorize = vi.fn(async () => false);
  expect(await transport.send(message, signal, authorize)).toEqual({ result: "failed" });
  expect(email).toHaveBeenCalledBefore(authorize);
  expect(request).not.toHaveBeenCalled();
});
