/** Organization rooms, including rooms kept from Zoom, Google Meet, Google
 *  Slides or ChatGPT, are deleted this many days after they close (L50,
 *  `2026-12-11`). `close_room` and `keep_zoom_rooms` stamp
 *  `purge_after = closed_at + 30 days`, and `purge_expired_organization_rooms`
 *  (`20261211120000`), called hourly through `run_zoom_expiry`
 *  (`askone-zoom-expiry`), deletes the room once that has passed. Every
 *  sentence that states the number reads it from here, including the one-time
 *  notice: the migration gave every room already closed this many days from the
 *  moment it applied, so none was deleted within hours of the rule going live
 *  (round 11). `tests/unit/organization-retention.test.ts` holds this constant
 *  to the SQL. */
export const ORGANIZATION_CLOSED_RETENTION_DAYS = 30;
