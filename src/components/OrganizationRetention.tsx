import { ORGANIZATION_CLOSED_RETENTION_DAYS, ROOM_RETENTION } from "@/lib/organization-retention";

/** One published organization-room retention promise across privacy, terms
 *  and the guides. Only the legal pages spell out the schedule exception.
 *  Its number is checked against the SQL, and the pages against each other, by
 *  `tests/unit/organization-retention.test.ts`. What it lists as deleted is what
 *  the purge's cascades take (`20261211120000`); what a workspace keeps — bans,
 *  name blocks, tokens, branding, the logo — is said where each is described.
 *  Its last sentence is the migration's one-time notice backfill (round 11). */
export function OrganizationRetention({ legal = false }: { legal?: boolean }) {
  return (
    <p data-retention="organization">
      An organization room, including one kept from Zoom, Google Meet, Google Slides or ChatGPT,
      keeps its data while open. {ROOM_RETENTION}
      {legal && ` If a closed room has a later session scheduled, it is kept until at least ${ORGANIZATION_CLOSED_RETENTION_DAYS} days after that session; for a repeating room that is its next session, and repeats that pass without the room opening don’t extend it. While it stays closed, changing or removing the schedule never brings that date forward. Reopening the room cancels deletion; closing it again starts over.`}{" "}
      Deleting the room removes everything in it,
      including its questions and comments, votes, surveys and their answers, participant hashes
      and display names, and the copy of the Q&amp;A saved when it closed.
      Deletion cannot be undone, so export what you need
      before then. When automatic deletion was switched on in December 2026, every organization room
      that had already closed was given {ORGANIZATION_CLOSED_RETENTION_DAYS} days from that day.
    </p>
  );
}
