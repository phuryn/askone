import { ANSWER_EMAIL, HOST_MODERATE } from "../room-copy";

export function escape(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export function mailRoomName(name: string) {
  return name.replace(/[\x00-\x1f\x7f\u2028\u2029]+/g, " ").trim();
}

// Mail clients have no app CSS. Mirror the light panel, text, amber-text,
// mute, body scale and survey measure in design/tokens.css. No remote assets.
export function mailParts(subject: string, intro: string) {
  const text = [intro];
  const html = [`<p style="margin:0 0 20px;font-size:17px">${escape(intro)}</p>`];
  function link(label: string, url: string) {
    text.push(label + "\n" + url);
    html.push(`<a style="display:inline-block;padding:13px 0;color:#8A5A00;text-decoration:underline" href="${escape(url)}">${escape(label)}</a><br>`);
  }
  function paragraph(value: string) {
    text.push(value);
    html.push(`<p style="margin:0 0 16px">${escape(value)}</p>`);
  }
  function content() {
    return {
      Subject: subject,
      TextBody: text.join("\n\n"),
      HtmlBody: `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>` +
        `<body style="margin:0;background:#FFFFFF;color:#1C1626"><div style="max-width:600px;margin:auto;padding:20px;overflow-wrap:anywhere;word-break:break-word;font:14.5px/1.45 Figtree,system-ui,-apple-system,'Segoe UI',sans-serif">` +
        html.join("") + "</div></body></html>",
    };
  }
  return { text, html, link, paragraph, content };
}

export function closingNotice(room: { name: string; code: string }, people: number, ready: boolean, origin: string) {
  const name = mailRoomName(room.name);
  const who = people === 1 ? "One person is" : `${people} people are`;
  const mail = mailParts("People are waiting for your answers in " + name,
    `${who} waiting for answers by email in ${name}.`);
  mail.paragraph(`Look for “${ANSWER_EMAIL.waiting}” in Moderate, Answered and Earlier.` +
    (ready ? " Some answers may already be ready to send." : ""));
  mail.paragraph(HOST_MODERATE);
  mail.link("Open your room", origin + "/rooms/" + room.code);
  mail.link("How it works", origin + "/docs/answers-by-email");
  return mail.content();
}
