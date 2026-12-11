/** AskOne's lockup: the lit lamp, then the wordmark. The share card draws it
 *  at these sizes (`src/app/opengraph-image.tsx`) and `scripts/brand.mjs`
 *  outlines the downloadable logo from the same numbers, so the file a person
 *  saves from the logo's menu is the signature the product already shows.
 *  Plain values only: the brand script imports this file directly with Node. */
export const LOCKUP = {
  /** The lamp's diameter, px. */
  lamp: 12,
  /** Between the lamp and the wordmark, px. */
  gap: 14,
  /** Bricolage Grotesque, the display face, at this size and weight. */
  fontSize: 30,
  fontWeight: 600,
  /** px, as CSS `letter-spacing`: after every letter. */
  letterSpacing: -0.4,
  word: "AskOne",
} as const;
