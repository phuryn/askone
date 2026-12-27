/* The narrated demo film, served from askone.org itself so the landing and
 * /slido-alternative load no third-party player, script or cookie. The local
 * poster loads with the page. With preload="none" the film and captions wait
 * for play. Its three files live in `public/media/` and stay out
 * of the public export (`open-source/manifest.json`), because the narration,
 * music and brand artwork are not offered under the AGPL;
 * `tests/unit/demo-film.test.ts` holds this record to those files. */
export const DEMO_FILM = {
  title: "Slido alternative with free AI moderation: AskOne live Q&A and polls",
  shortTitle: "AskOne live Q&A and polls",
  description:
    "How people join and ask, who reads questions first, polls and quizzes, where AskOne runs, and what it costs.",
  video: "/media/askone-demo.mp4",
  poster: "/media/askone-demo.jpg",
  captions: "/media/askone-demo.vtt",
  width: 1920,
  height: 1080,
  seconds: 71,
  uploadDate: "2026-12-27",
  youtube: "https://youtu.be/wd4yTTl7wRM",
} as const;

/** ISO 8601 duration, `PT1M11S`. */
export function filmDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `PT${minutes ? `${minutes}M` : ""}${seconds % 60}S`;
}
