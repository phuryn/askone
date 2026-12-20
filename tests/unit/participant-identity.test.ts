import { describe, expect, it, vi } from "vitest";
import { id } from "@/lib/validation";
import { hashZoomUser } from "@/lib/zoom-host-crypto";
import { assistantParticipantIdentity, assistantRequestId } from "@/lib/participant-identity";

vi.mock("server-only", () => ({}));

const pepper = "test-pepper";
const subject = "verified-subject";
const identity = assistantParticipantIdentity("chatgpt", subject, pepper);

describe("assistant participant identities", () => {
  it("uses a stable keyed hash and separates providers and host identity", () => {
    expect(identity).toEqual(assistantParticipantIdentity("chatgpt", subject, pepper));
    expect(identity.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(identity.tokenHash).not.toBe(hashZoomUser(`chatgpt:${subject}`, pepper));
    expect(identity.tokenHash).not.toBe(assistantParticipantIdentity("clerk", subject, pepper).tokenHash);
    expect(identity.tokenHash).not.toBe(assistantParticipantIdentity("chatgpt", subject, "different-pepper").tokenHash);
    expect(identity.tokenHash).not.toBe(assistantParticipantIdentity("chatgpt", "other-subject", pepper).tokenHash);
    expect(JSON.stringify(identity)).not.toContain(subject);
  });

  it("refuses a missing verified identity or pepper", () => {
    expect(() => assistantParticipantIdentity("chatgpt", "", pepper)).toThrow("invalid_participant_identity");
    expect(() => assistantParticipantIdentity("clerk", subject, "")).toThrow("invalid_participant_identity");
  });
});

describe("assistant request UUIDs", () => {
  it.each(["retry", "", "retry:with delimiters\u0000💡", "00000000-0000-4000-8000-000000000001"])("scopes the stable UUID for %j", request => {
    const first = assistantRequestId(identity, "room-a", request);
    expect(id.parse(first)).toBe(first);
    expect(first).toBe(assistantRequestId(identity, "room-a", request));
    expect(first).not.toBe(assistantRequestId(identity, "room-b", request));
    expect(first).not.toBe(assistantRequestId(assistantParticipantIdentity("clerk", subject, pepper), "room-a", request));
    expect(first).not.toBe(assistantRequestId(identity, "room-a", request + " "));
  });

  it("mints a fresh valid UUID when omitted", () => {
    const first = assistantRequestId(identity, "room-a");
    expect(id.parse(first)).toBe(first);
    expect(first).not.toBe(assistantRequestId(identity, "room-a"));
  });
});
