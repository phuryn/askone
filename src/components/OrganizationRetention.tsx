import { ORGANIZATION_CLOSED_RETENTION_DAYS } from "@/lib/organization-retention";

/** One published organization-room retention promise across privacy, terms
 *  and the guides that state it, beside `ZoomRetention`. Its number is
 *  checked against the applied SQL, and the pages against each other, by
 *  `tests/unit/organization-retention.test.ts`. What it lists as deleted is what
 *  the purge's cascades take (`20261211120000`); what a workspace keeps — bans,
 *  name blocks, tokens, branding, the logo — is said where each is described.
 *  Its last sentence is the migration's one-time notice backfill (round 11). */
export function OrganizationRetention() {
  return (
    <p data-retention="organization">
      An organization room, including one kept from Zoom, Google Meet, Google Slides or ChatGPT,
      keeps its data while it is open and after it closes, until{" "}
      <strong>{ORGANIZATION_CLOSED_RETENTION_DAYS} days after it closes</strong>. Then the room is
      deleted automatically with everything in it: its questions and comments, votes, surveys and
      their answers, participant hashes and display names, and the copy of the Q&amp;A saved when it
      closed. Reopening the room stops the clock; closing it again starts a new{" "}
      {ORGANIZATION_CLOSED_RETENTION_DAYS} days. Deletion cannot be undone, so export what you need
      before then. When automatic deletion was switched on in December 2026, every organization room
      that had already closed was given {ORGANIZATION_CLOSED_RETENTION_DAYS} days from that day.
    </p>
  );
}
