import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import { env } from "./env";

export type AssistantParticipantIdentity = Readonly<{ kind: "assistant"; tokenHash: string }>;

/** Call only with an identity verified by the surface's authentication code.
 * The keyed identity is all that crosses into participation or its database. */
export function assistantParticipantIdentity(
  provider: "chatgpt" | "clerk", verifiedId: string, pepper = env().API_TOKEN_PEPPER,
): AssistantParticipantIdentity {
  if (!verifiedId || !pepper) throw new Error("invalid_participant_identity");
  const key = createHmac("sha256", pepper).update("askone/participant/identity/v1").digest();
  const tokenHash = createHmac("sha256", key).update(`${provider}-participant:${verifiedId}`).digest("hex");
  return { kind: "assistant", tokenHash };
}

/** The database scopes retries to a participant and room. Encode the free-form
 * assistant request ID as a custom UUID (v8), using the resolved room's ID so
 * all references to the same room agree. No raw request ID is persisted. */
export function assistantRequestId(identity: AssistantParticipantIdentity, roomId: string, requestId?: string): string {
  if (requestId === undefined) return randomUUID();
  const bytes = createHmac("sha256", Buffer.from(identity.tokenHash, "hex"))
    .update(JSON.stringify(["askone/participant/request/v1", roomId, requestId])).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
