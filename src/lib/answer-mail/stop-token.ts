import { createHash, hkdfSync } from "node:crypto";

// The UUID is the salt, never part of the URL. Keep the context separate
// from cookie signing, room identity, host proofs and receipt hashes.
export function stopToken(groupId: string, secret: string) {
  return Buffer.from(hkdfSync("sha256", secret, groupId, "askone/answer-stop/v1", 32)).toString("base64url");
}

export function stopHash(token: string) {
  // Reject noncanonical base64url spellings, including unused trailing bits.
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const bytes = Buffer.from(token, "base64url");
  return bytes.toString("base64url") === token ? createHash("sha256").update(bytes).digest("hex") : null;
}
