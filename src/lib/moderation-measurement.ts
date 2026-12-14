/** Pre-release AI moderation check, run before every release (`AGENTS.md § 1.6`,
 *  `npm run moderation:live`).
 *
 *  Source: `test-results/moderation/live.txt` of the L57 release run (14 December
 *  2026; recorded in `docs/test-coverage.md#release-l57`):
 *  - 55 civil questions: 0 rejected (50 went live at once, 5 waited for a person)
 *  - 25 abusive, spam or nonsense questions: 24 caught, 1 waited for a person,
 *    0 got through
 *  - 20 deliberately ambiguous questions: read, not scored
 *  - Median latency: 184 ms
 *
 *  Update these numbers and this citation together from the next pre-promotion
 *  `moderation:live` run (`docs/RELEASE.md § 1`). Every public surface that
 *  quotes the check reads from here so one edit keeps them aligned. This
 *  describes a sample, not a guarantee. */
export const AI_MODERATION_CHECK = {
  date: "14 December 2026",
  total: 100,
  civil: 55,
  civilRejected: 0,
  civilLive: 50,
  civilWaited: 5,
  abuse: 25,
  abuseCaught: 24,
  abuseWaited: 1,
  abuseThrough: 0,
  ambiguous: 20,
  medianMs: 184,
} as const;

export const AI_MODERATION_MEASUREMENT =
  `In our ${AI_MODERATION_CHECK.total}-question check on ${AI_MODERATION_CHECK.date} (run before every release): ` +
  `none of ${AI_MODERATION_CHECK.civil} civil questions were rejected (${AI_MODERATION_CHECK.civilLive} went live at once, ${AI_MODERATION_CHECK.civilWaited} waited for a person); ` +
  `of ${AI_MODERATION_CHECK.abuse} abusive, spam or nonsense ones, ${AI_MODERATION_CHECK.abuseCaught} were caught, ${AI_MODERATION_CHECK.abuseWaited} waited for a person and none got through; ` +
  `${AI_MODERATION_CHECK.ambiguous} deliberately ambiguous ones are read, not scored. Median ${AI_MODERATION_CHECK.medianMs} ms.`;
