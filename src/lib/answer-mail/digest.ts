import { escape, mailParts, mailRoomName } from "./content";
import type { AnswerMessage } from "./transport";

// A written answer mirrors the room's host comment (`.qrow__comment`): the label, then the
// text as typed beside a 2px rule. Rules separate each question and the room-wide link
// (Pawel's look, 2026-12-18: a long multi-line reply in quotation marks ran into the next
// links). Only what Outlook for Windows (Word's engine) renders: a border and padding on a
// table cell, never on a div or an hr; line breaks as <br>, never pre-wrap alone; hex colours
// (the light `--line-strong` and `--line` composited over `--panel`), never rgba.
export const MAIL_RULE_STRONG = "#8E8B93";
export const MAIL_RULE = "#E8E8E9";
const TABLE = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"`;
const RULE = `${TABLE} width="100%"><tr><td height="20" style="height:20px;border-bottom:1px solid ${MAIL_RULE};` +
  `font-size:0;line-height:0">&nbsp;</td></tr></table>`;
const TEXT_RULE = "————————————";

// Leading and repeated spaces (an indented list, code) become &nbsp;, because
// pre-wrap is ignored by Outlook for Windows (round 44, 2026-12-18).
function lines(value: string) {
  return escape(value).split(/\r\n?|\n/)
    .map(line => line.replace(/^ +| {2,}/g, run => "&nbsp;".repeat(run.length))).join("<br>");
}

export function answerDigest({ room, questions, answered, stopUrl }: AnswerMessage) {
  const name = mailRoomName(room.name);
  const intro = questions.length === 1
    ? `Your host sent an answer to your question in ${name}.`
    : `Your host sent answers to ${questions.length} of your questions in ${name}.`;
  const { text, html, link, content } = mailParts("Your answers from " + name, intro);
  function rule() {
    text.push(TEXT_RULE);
    html.push(RULE);
  }
  questions.forEach((q, index) => {
    if (index > 0) rule();
    const question = `“${q.question}”`;
    text.push(question + "\nFrom the host:\n" + q.answer);
    html.push(`<p style="margin:16px 0 8px"><strong>${lines(question)}</strong></p>`,
      `${TABLE}><tr><td style="padding:0 0 0 12px;border-left:2px solid ${MAIL_RULE_STRONG}">` +
        `<p style="margin:0 0 4px;color:#655D74;font-size:13px;font-weight:500">From the host</p>` +
        `<p style="margin:0">${lines(q.answer)}</p></td></tr></table>`);
    if (!q.unpublished) link(q.earlier ? "See in Earlier" : q.url === answered?.url ? "See in Answered" : "See the comment in Live", q.url);
  });
  if (answered && answered.count > 0) {
    rule();
    if (answered.earlierUrl) {
      link("Read this session’s answered questions", answered.url);
      link("Read earlier sessions", answered.earlierUrl);
    } else link(answered.count === 1 ? "See the answered question in this room"
      : `See all ${answered.count} answered questions in this room`, answered.url);
  }
  const reason = "You’re getting this email because you follow your questions in this room.";
  text.push(reason);
  html.push(`<p style="margin:20px 0 0;color:#655D74;font-size:13px">${reason}</p>`);

  link("Stop all answer emails", stopUrl);
  return {
    ...content(),
    Headers: [
      { Name: "List-Unsubscribe", Value: "<" + stopUrl + ">" },
      { Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" },
    ],
  };
}
