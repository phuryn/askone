import { roomCode } from "./validation";

/** A pasted link contributes only its room segment. The destination is always local. */
export function normalizeJoinCode(input: string): string | null {
  const trimmed = input.trim();
  // Strip sentence punctuation only at the end of the link. Embedded junk stays invalid.
  const code = /\/r\/([^/?#\s]*?)(?:[/?#\s]|[.,;:!)\]>"'”’]+(?:\s|$)|$)/i.exec(trimmed)?.[1] ?? trimmed;
  const parsed = roomCode.safeParse(code.replace(/[\s\p{Dash_Punctuation}]/gu, ""));
  return parsed.success ? parsed.data : null;
}
