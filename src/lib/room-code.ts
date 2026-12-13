import { randomInt } from "node:crypto";

/* The join code. Two jobs pulling against each other: a room full of people
   must read it off a screen and type it correctly the first time
   (`design/README.md` — six lit cells), and it is the room's unlisted public id.

   So: six characters from a 29-character alphabet with the confusable pairs
   removed (no I/1, no L, no O/0, no S/5) — about 29 bits, drawn from a CSPRNG,
   and readable after the room closes until deletion. See `docs/permissions.md`
   for guessing odds and what the public id can disclose. */

export const CODE_ALPHABET = "ABCDEFGHJKMNPQRTUVWXYZ2346789";
export const CODE_LENGTH = 6;

export function newRoomCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return code;
}
