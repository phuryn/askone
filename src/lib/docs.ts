/* The documentation section's table of contents, in one place, because four
   surfaces have to agree on it: the index at `/docs`, each guide's own
   metadata, `sitemap.ts`, and the tests that pin all three. A guide listed
   here with a title its page does not carry, or a page missing from the
   sitemap, is the drift this module exists to make impossible.

   Plain data only, so the sitemap can read it without pulling a
   page into its bundle. */

import { ANSWER_EMAIL } from "./room-copy";

export type DocsEntry = {
  href: `/docs/${string}`;
  title: string;
  /** The index's one-line summary and the page's meta description. */
  summary: string;
};

/** Date of the latest update to the shared guides. Some integration references
 *  also show the date their own instructions were last revised. */
export const DOCS_UPDATED = "11 December 2026";

export const DOCS_INDEX = {
  href: "/docs",
  title: "Guides",
  summary: "How to run live Q&A and surveys with AskOne: rooms, participants, surveys, moderation, results, data retention and integrations.",
  updated: "18 December 2026",
} as const;

/** The product guides, in the order a new host needs them. */
export const DOCS_GUIDES = [
  {
    href: "/docs/open-a-room",
    title: "Open a room",
    summary: "Sign in, create a room, choose its moderation, open it now or save it for later, and how many rooms your plan keeps open.",
  },
  {
    href: "/docs/invite-participants",
    title: "Invite participants",
    summary: "Share the join link, code or QR code, put the projector view on screen, and what joining looks like for an audience with no account.",
  },
  {
    href: "/docs/publish-a-survey",
    title: "Publish a survey",
    summary: "Polls, quizzes, ratings and word clouds: drafting and launching them, sharing results, closing them and taking them off the screens.",
  },
  {
    href: "/docs/moderation",
    title: "Moderation",
    summary: "No moderation, AI moderation or human moderation, changing it mid-session, the moderator's controls, bans, and inviting moderators.",
  },
  {
    href: "/docs/answers-by-email",
    title: ANSWER_EMAIL.setting,
    summary: "How to follow your questions privately, who sends the answers, what each email includes and how to stop.",
  },
  {
    href: "/docs/survey-results",
    title: "View survey results",
    summary: "Live counts in the console, results on the audience's phones and the projector, the closed-room Report, and CSV exports.",
  },
  {
    href: "/docs/close-a-room",
    title: "Closing a room and data retention",
    summary: "What closing a room does and does not do, reopening and duplicating it, and how long room data is kept.",
  },
  {
    href: "/docs/branding",
    title: "Use your own branding",
    summary: "Premium: choose a colour scheme or your own colour, add your logo, preview what your audience sees, and what happens on Free.",
  },
] as const satisfies readonly DocsEntry[];

/** Setup and support for the integrations. In the sitemap beside their Works
 *  with pages since L44 (`2026-12-10`): each carries its own canonical and is
 *  indexable, and the reason that once held them out, the Zoom guide written
 *  as an orphan for the Marketplace review in K9, ended when the footer, the
 *  docs index and the Works with pages began linking them. */
export const DOCS_INTEGRATIONS = [
  {
    href: "/docs/zoom",
    title: "AskOne for Zoom",
    summary: "Live Q&A inside a Zoom meeting: adding, using and removing the Zoom app.",
  },
  {
    href: "/docs/meet",
    title: "AskOne for Google Meet",
    summary: "Live Q&A inside a Google Meet call: adding, using and removing the Meet add-on.",
  },
  {
    href: "/docs/slides",
    title: "AskOne for Google Slides",
    summary: "Start live Q&A from Google Slides, insert a join slide with a QR code, and keep it updated for your next session.",
  },
  {
    href: "/docs/chatgpt",
    title: "AskOne for ChatGPT",
    summary: "Create a Q&A room or a poll from a ChatGPT conversation: adding, using and removing the plugin.",
  },
  {
    href: "/docs/claude",
    title: "AskOne for Claude",
    summary: "Add the AskOne plugin to Claude or Claude Code, then prepare a Q&A room, launch polls and draft a recap.",
  },
  {
    href: "/docs/mcp",
    title: "AskOne MCP server and API",
    summary: "Let an AI agent or your own code create and run rooms, surveys and moderation, and read the results, through the hosted or local MCP server or the REST API.",
  },
] as const satisfies readonly DocsEntry[];

type GuideHref = typeof DOCS_GUIDES[number]["href"] | typeof DOCS_INTEGRATIONS[number]["href"];
const GUIDE_ORDER = [...DOCS_GUIDES, ...DOCS_INTEGRATIONS];

/** One entry by its route, for a page's metadata and heading. */
export function docsEntry(href: GuideHref): DocsEntry {
  const entry = GUIDE_ORDER.find(item => item.href === href);
  if (!entry) throw new Error(`No documentation entry for ${href}`);
  return entry;
}

/** Continue in the order shown on the index, then return to the index. */
export function nextDocsEntry(href: DocsEntry["href"]): Pick<DocsEntry, "href" | "title"> | typeof DOCS_INDEX {
  const index = GUIDE_ORDER.findIndex(entry => entry.href === href);
  if (index < 0) throw new Error(`No documentation entry for ${href}`);
  return GUIDE_ORDER[index + 1] ?? DOCS_INDEX;
}

/** A guide's page title. The root layout appends " — AskOne" to every title,
 *  so a title that already names AskOne takes itself whole, and the
 *  integration guides read "AskOne for Zoom" rather than "AskOne for Zoom —
 *  AskOne" (L44, `2026-12-10`). */
export function docsTitle(entry: Pick<DocsEntry, "title">): string | { absolute: string } {
  return entry.title.startsWith("AskOne") ? { absolute: entry.title } : entry.title;
}

/** The documentation index, the general product guides and the integration
 *  setup guides. */
export const DOCS_SITEMAP_PATHS: readonly string[] = [
  DOCS_INDEX.href,
  ...DOCS_GUIDES.map(guide => guide.href),
  ...DOCS_INTEGRATIONS.map(guide => guide.href),
];
