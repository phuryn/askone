// Most format controls add no glyph or change the direction of adjacent text.
// Keep the ones that shape a script or select an emoji glyph in context.
// Unicode 17 PropList.txt's Prepended_Concatenation_Mark is not a JS property escape.
const scriptMarks = /[\u0600-\u0605\u06dd\u070f\u0890-\u0891\u08e2\u{110bd}\u{110cd}]/u;
const shapingFormats = /[\u180e\u200c\u200d\u{e0020}-\u{e007f}]/u;
// The three emoji subdivision flags use tag characters to select the flag.
const formatsOrEmojiFlag = /\u{1f3f4}\u{e0067}\u{e0062}(?:\u{e0065}\u{e006e}\u{e0067}|\u{e0073}\u{e0063}\u{e0074}|\u{e0077}\u{e006c}\u{e0073})\u{e007f}|\p{Cf}/gu;
const joiningScript = /\p{Script_Extensions=Arabic}|\p{Script_Extensions=Syriac}|\p{Script_Extensions=Mongolian}|\p{Script_Extensions=Nko}|\p{Script_Extensions=Adlam}/u;
const nonShapingScript = /\p{Script_Extensions=Latin}|\p{Script_Extensions=Cyrillic}|\p{Script_Extensions=Greek}/u;

/** A blank field can clear a value. A field filled with invisible characters cannot. */
export const isBlankText = (text: string) => /^(?:[^\S\p{Cc}\ufeff]|[\t\n\r])*$/u.test(text);

/** Normalize layout whitespace and drop the other control characters. */
export function cleanControlCharacters(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(/(?!\n)\p{Cc}/gu, "");
}

export function cleanVisibleText(text: string): string {
  const withoutControls = cleanControlCharacters(text);
  if (!/\p{Cf}/u.test(withoutControls)) return withoutControls;
  const withShaping = withoutControls.replace(/\p{Cf}/gu, char => shapingFormats.test(char) || scriptMarks.test(char) ? char : "");
  const leftCluster = /(?<=(\p{L})(\p{M}*))/uy;
  const rightCluster = /\p{M}*(\p{L})/uy;
  const emojiJoiner = /(?<=\p{Extended_Pictographic}[\p{M}\p{Emoji_Modifier}]*)\u200d(?=\p{Extended_Pictographic})/uy;
  return withShaping.replace(formatsOrEmojiFlag, (part: string, offset: number) => {
    if (part.startsWith("\u{1f3f4}") || scriptMarks.test(part)) return part;
    if (!/[\u180e\u200c\u200d]/u.test(part)) return "";
    emojiJoiner.lastIndex = offset;
    if (emojiJoiner.test(withShaping)) return part;

    // Look only at the clusters beside a join control. Indic scripts can need
    // one after a virama, including in the last cluster of a word.
    leftCluster.lastIndex = offset;
    rightCluster.lastIndex = offset + part.length;
    const left = leftCluster.exec(withShaping);
    const right = rightCluster.exec(withShaping);
    if (part === "\u180e") return left && right && /\p{Script=Mongolian}/u.test(left[1]) && /\p{Script=Mongolian}/u.test(right[1]) ? part : "";
    if ((left && joiningScript.test(left[1])) || (right && joiningScript.test(right[1]))) return part;
    return left && !nonShapingScript.test(left[1]) && (left[2] || (right && !nonShapingScript.test(right[1]))) ? part : "";
  });
}
