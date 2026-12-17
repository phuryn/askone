import { siteHost } from "./site-url";

/** Fictional room used across product and guide pictures. Its address uses this
 *  site's own host, as the guides' text does (`askone.org` in production): a
 *  reader takes the address in a picture for the shape of their own link, and
 *  `example.com` there read as somebody else's product. Each sample code
 *  holds a character `CODE_ALPHABET` has never issued (5, 0; the alphabet is
 *  unchanged since the first commit), so a code read off a picture and typed
 *  looks like a real one and reaches no room. */
export const sampleJoinUrl = (code: string) => `https://${siteHost()}/r/${code}`;

export const SAMPLE_ROOM = {
  name: "Workshop Q&A",
  code: "TEAM45",
  questions: [
    { text: "Can we see a worked example?", votes: 8, age: "18 min ago" },
    { text: "Will you share the slides afterwards?", votes: 5, age: "3 min ago" },
  ],
  waiting: "Where should I start if I missed the first session?",
  waitingAge: " · 7 min",
  upcoming: { name: "Practice Q&A", code: "DRAFT0" },
  report: { approved: 1, answered: 1, waiting: 1 },
} as const;
