import { roomCode } from "./validation";

/** A pasted link contributes only its room segment. The destination is always local. */
export function normalizeJoinCode(input: string): string | null {
  const trimmed = input.trim();
  // The host's copied invite puts a comma and a space immediately after the link.
  const code = /\/r\/([^/?#]*?)(?:[/?#]|,\s|$)/i.exec(trimmed)?.[1] ?? trimmed;
  const parsed = roomCode.safeParse(code.replace(/[\s\p{Dash_Punctuation}]/gu, ""));
  return parsed.success ? parsed.data : null;
}
