import { readFileSync } from "node:fs";
import { join } from "node:path";

// A script-free document outside the Clerk and analytics layouts. All markup
// is static, including the kit's Lucide glyphs. Never echo the bearer URL.
const screens = {
  confirm: {
    title: "Stop all answer emails?",
    note: "This will stop answers by email in every room you follow. Your questions and AskOne account will stay as they are.",
    icon: '<path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7"></path><rect x="2" y="4" width="20" height="16" rx="2"></rect>',
  },
  stopped: {
    title: "Answer emails stopped",
    note: "You’ve stopped following in all rooms. Your questions are still there. You can follow again from a room.",
    icon: '<path d="M22 13V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h8"></path><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path><path d="m16 19 2 2 4-4"></path>',
  },
  already: {
    title: "You’ve already stopped",
    note: "There’s nothing else to do. You can follow again from a room.",
    icon: '<circle cx="12" cy="12" r="10"></circle><path d="m9 12 2 2 4-4"></path>',
  },
  invalid: {
    title: "This link isn’t valid",
    note: "Nothing changed. Try the link in your latest answer email or stop following in the room where you asked.",
    icon: '<path d="M22 13V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h9"></path><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path><path d="m17 17 4 4"></path><path d="m21 17-4 4"></path>',
  },
};

const styles = [
  readFileSync(join(process.cwd(), "node_modules/tailwindcss/preflight.css"), "utf8"),
  readFileSync(join(process.cwd(), "design/tokens.css"), "utf8"),
  readFileSync(join(process.cwd(), "design/kit.css"), "utf8"),
].join("\n");

export const headers = {
  "Cache-Control": "private, no-store",
  "Netlify-CDN-Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

export function screen(state: keyof typeof screens, status = 200) {
  const { title, note, icon } = screens[state];
  const action = state === "confirm" ? `
    <form method="post" class="cluster">
      <button class="btn btn--primary btn--tap" type="submit" name="List-Unsubscribe" value="One-Click">Stop all answer emails</button>
    </form>
    <p class="field__hint">You can close this tab to keep following.</p>`
    : state === "invalid" ? "" : '<p class="field__hint">You can close this tab.</p>';
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · AskOne</title><style>${styles}</style></head>
<body><main class="screen"><div class="page page--narrow">
<section class="panel" aria-labelledby="heading"><div class="panel__pane"><div class="stack" style="--gap:var(--s-4)">
  <div class="cluster"><span class="chip">
    <svg aria-hidden="true" class="icon" style="--icon:16px" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icon}</svg> AskOne · Answer emails
  </span></div>
  <h1 class="empty__title empty__title--sm" id="heading">${title}</h1>
  <p class="panel__note">${note}</p>${action}
</div></div></section></div></main></body></html>`, {
    status, headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
  });
}
