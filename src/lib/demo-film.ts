/* The narrated demo film, published on YouTube on 24 December 2026 and served
 * from askone.org itself, so /slido-alternative loads no third-party player,
 * script or cookie: `<video>` with `preload="none"` fetches nothing until a
 * visitor presses play. Its three files live in `public/media/` and stay out
 * of the public export (`open-source/manifest.json`), because the narration,
 * music and brand artwork are not offered under the AGPL;
 * `tests/unit/demo-film.test.ts` holds this record to those files. */
export const DEMO_FILM = {
  title: "Slido alternative with free AI moderation: AskOne live Q&A and polls",
  description:
    "How people join and ask, who reads questions first, polls and quizzes, where AskOne runs, and what it costs.",
  video: "/media/askone-demo.mp4",
  poster: "/media/askone-demo.jpg",
  captions: "/media/askone-demo.vtt",
  width: 1920,
  height: 1080,
  seconds: 71,
  uploadDate: "2026-12-24",
  youtube: "https://youtu.be/pgIxWjsLrlI",
} as const;

/** ISO 8601 duration, `PT1M11S`. */
export function filmDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `PT${minutes ? `${minutes}M` : ""}${seconds % 60}S`;
}
