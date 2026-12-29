import { readdirSync, readFileSync } from "node:fs";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PrivacyPage from "@/app/privacy/page";
import TermsPage from "@/app/terms/page";
import CloseARoomPage from "@/app/docs/close-a-room/page";
import ZoomDocsPage from "@/app/docs/zoom/page";
import MeetDocsPage from "@/app/docs/meet/page";
import SlidesDocsPage from "@/app/docs/slides/page";
import ChatGptDocsPage from "@/app/docs/chatgpt/page";
import { FollowReview, FollowSuccess } from "@/components/screens/FollowReview";
import { roomClosePrompt } from "@/components/screens/room-actions";
import { ORGANIZATION_CLOSED_RETENTION_DAYS, ROOM_RETENTION } from "@/lib/organization-retention";

/* The organization-room retention promise, held to the code that keeps it —
 * the shape of `zoom-legal-agreement.test.ts` and `mcp-call-retention.test.ts`.
 * Five pages share the base rule. Only the legal pages explain schedules.
 * The number is the interval used when a deadline applies. Reopen clears it.
 * The purge and its read-only preview both exclude the demo and repeating
 * organization rooms. The purge rides the existing `askone-zoom-expiry` schedule
 * through `run_zoom_expiry()` with no second cron job (`AGENTS.md § 1.2`). */

const MIGRATIONS = new URL("../../supabase/migrations/", import.meta.url);
const FILES = readdirSync(MIGRATIONS).filter(name => /^\d{14}_\w+\.sql$/.test(name)).sort();
const read = (name: string) => readFileSync(new URL(name, MIGRATIONS), "utf8");
const PURGE_FILE = "20261211120000_organization_room_purge.sql";
const PURGE = read(PURGE_FILE);
const REPEATING = read("20261227100000_repeating_room_retention.sql");

/** The current definition of a function: its body in the newest migration
 *  that (re)creates it, which is the one the database runs. */
function current(name: string): string {
  // A revoke or grant also names `function public.<name>(`; only a create defines it.
  const definition = () => new RegExp(`create (?:or replace )?function public\\.${name}\\(`, "gi");
  const file = [...FILES].reverse().find(candidate => definition().test(read(candidate)));
  expect(file, `no migration defines public.${name}`).toBeDefined();
  const sql = read(file!);
  const start = [...sql.matchAll(definition())].at(-1)!.index!;
  return sql.slice(start, sql.indexOf("$$;", sql.indexOf("$$", start) + 2));
}

const STATEMENT_PAGES: ComponentType[] = [PrivacyPage, TermsPage, CloseARoomPage, ZoomDocsPage, MeetDocsPage];
const statements = STATEMENT_PAGES.map(page =>
  [...renderToStaticMarkup(createElement(page)).matchAll(/<p data-retention="organization">([\s\S]*?)<\/p>/g)]
    .map(match => match[1].replace(/\s+/g, " ")));

describe("the published organization-room retention promise", () => {
  it("keeps the schedule exception on privacy and terms alone", () => {
    const days = ORGANIZATION_CLOSED_RETENTION_DAYS;
    const later = `We keep a room while its schedule repeats and for at least ${days} days after the repeat ends. `
      + `A later one-off session delays deletion until at least ${days} days after its scheduled start. `
      + "Changing or removing the schedule never brings deletion forward while the room stays closed. "
      + `Reopening cancels deletion. The ${days} days start over when the room closes again.`;
    expect(ROOM_RETENTION).toBe(`A closed room is deleted automatically ${ORGANIZATION_CLOSED_RETENTION_DAYS} days after it closes.`);
    for (const statement of statements) expect(statement).toHaveLength(1);
    expect(statements[1]).toEqual(statements[0]);
    expect(statements[0][0]).toContain(`${ROOM_RETENTION} ${later}`);
    for (const guide of statements.slice(2)) expect(guide[0]).toBe(statements[0][0].replace(` ${later}`, ""));
    for (const page of STATEMENT_PAGES.slice(2)) {
      expect(renderToStaticMarkup(createElement(page))).not.toMatch(/days start at the next scheduled time|never brings deletion forward|repeat ends|Reopening cancels deletion/);
    }
    expect(statements[0][0]).not.toMatch(/repeats that pass|next scheduled time/);
    expect(statements[0][0]).toContain("deleted automatically");
    expect(statements[0][0]).toContain("Google Slides");
  });

  it("explains when following ends without promising a deletion date", () => {
    const props = { room: { code: "ABC123", name: "Team retro", branded: false }, email: "reader@example.com" };
    const review = renderToStaticMarkup(createElement(FollowReview, { ...props, reviewer: "reader" }));
    const success = renderToStaticMarkup(createElement(FollowSuccess, props));
    expect(success).toContain("You can stop in the room or by email. Following ends when the room is deleted.");
    expect(review + success).not.toContain(ROOM_RETENTION);
  });

  it("states the one-time notice the migration gives rooms already closed when it applies", () => {
    expect(statements[0][0]).toContain("When automatic deletion was switched on in December 2026, every organization room "
      + `that had already closed was given ${ORGANIZATION_CLOSED_RETENTION_DAYS} days from that day.`);
    const backfill = PURGE.replace(/--.*$/gm, "").replace(/\s+/g, " ")
      .match(/update public\.rooms r set purge_after = now\(\) \+ interval '(\d+) days' where r\.status = 'closed' and r\.purge_after < now\(\) \+ interval '(\d+) days' and exists \(select 1 from public\.workspaces w where w\.id = r\.workspace_id and w\.kind = 'organization'\);/);
    expect(backfill, "the notice backfill").not.toBeNull();
    expect(Number(backfill![1])).toBe(ORGANIZATION_CLOSED_RETENTION_DAYS);
    expect(Number(backfill![2])).toBe(ORGANIZATION_CLOSED_RETENTION_DAYS);
    // It runs before any function the schedule calls can delete, in the same file and transaction.
    expect(PURGE.indexOf("update public.rooms r set purge_after")).toBeLessThan(PURGE.indexOf("create or replace function"));
  });

  it("removes the old 'not running yet' admission from every legal page and retention guide", () => {
    for (const page of [...STATEMENT_PAGES, SlidesDocsPage, ChatGptDocsPage]) {
      const html = renderToStaticMarkup(createElement(page));
      expect(html).not.toMatch(/not running yet/i);
    }
  });

  it("uses the same interval for ordinary closes, schedule changes and ending a repeat", () => {
    // The member, API and token close, a Zoom room kept into an organization, and reopen.
    const deadline = current("organization_room_deadline").replace(/\s+/g, " ");
    expect(deadline).toContain("greatest(p_previous, greatest(p_closed_at,p_starts_at) + interval '"
      + ORGANIZATION_CLOSED_RETENTION_DAYS + " days')");
    expect(current("close_room")).toContain("purge_after=public.organization_room_deadline(v_now,starts_at,schedule_auto_open,null)");
    expect(current("keep_zoom_rooms")).toContain("public.organization_room_deadline(closed_at,null,false,null)");
    expect(current("set_room_schedule")).toContain("public.organization_room_deadline(v_room.closed_at,p_starts_at,v_auto,v_room.purge_after)");
    expect(current("retain_repeating_room").replace(/\s+/g, " ")).toContain(
      "new.purge_after := public.organization_room_deadline( greatest(clock_timestamp(), new.closed_at), new.starts_at, new.schedule_auto_open, greatest(v_previous, old.purge_after))");
    expect(current("open_due_room")).toContain("closed_at=null,purge_after=null");
    expect(current("reopen_room")).toContain("closed_at=null,purge_after=null");
  });

  it("backfills only dated, closed organization repeats under the same trigger as live writes", () => {
    const sql = REPEATING.replace(/--.*$/gm, "").replace(/\s+/g, " ");
    expect(sql).toContain("before insert or update of status, workspace_id, starts_at, schedule_repeat, schedule_auto_open, purge_after "
      + "on public.rooms for each row execute function public.retain_repeating_room(); "
      + "update public.rooms r set purge_after = null where r.status = 'closed' and r.purge_after is not null "
      + "and r.starts_at is not null and r.schedule_repeat in ('week', '2weeks') "
      + "and exists (select 1 from public.workspaces w where w.id = r.workspace_id and w.kind = 'organization') "
      + "and not exists (select 1 from public.demo_room_resets d where d.room_id = r.id);");
  });

  it.each([undefined, true, false])("drops only the retention sentence from a repeating room's Close prompt (revealing %s)", revealing => {
    const ordinary = roomClosePrompt(revealing);
    expect(ordinary.description).toMatch(/only while its results are shared\./);
    expect(ordinary.description.endsWith(` ${ROOM_RETENTION}`)).toBe(true);
    expect(roomClosePrompt(revealing, false)).toEqual(ordinary);
    expect(roomClosePrompt(revealing, true)).toEqual({
      ...ordinary, description: ordinary.description.replace(` ${ROOM_RETENTION}`, ""),
    });
  });
});

describe("the purge selects expired, closed non-demo organization and personal rooms", () => {
  /** The selection, with the two functions' clocks named alike. */
  const predicate = (body: string) => body.match(/where (r\.status = 'closed'[\s\S]*?r\.workspace_id = p_workspace_id\))/)?.[1]
    .replace(/v_now|now\(\)/g, "<now>").replace(/\s+/g, " ");

  it("states every condition, excludes demo_room_resets, and preview matches purge", () => {
    const purge = predicate(current("purge_expired_organization_rooms"));
    expect(purge).toBe("r.status = 'closed' and r.purge_after is not null and r.purge_after <= <now> "
      + "and exists (select 1 from public.workspaces w where w.id = r.workspace_id "
      + "and (w.kind = 'personal' or (w.kind = 'organization' and r.schedule_repeat = 'none'))) "
      + "and not exists (select 1 from public.demo_room_resets d where d.room_id = r.id) "
      + "and (p_workspace_id is null or r.workspace_id = p_workspace_id)");
    expect(predicate(current("organization_purge_preview"))).toBe(purge);
  });

  it("uses the purge predicate for the job probe with a strict two-hour grace period", () => {
    const purge = predicate(current("purge_expired_organization_rooms"))!;
    const conditions = purge.replace("<= <now>", "< now() - interval '2 hours'")
      .replace(/ and \(p_workspace_id.*$/, "");
    expect(current("cleanup_job_health").replace(/\s+/g, " ")).toContain(`where ${conditions} );`);
  });

  it("takes rows it can lock now, bounds waiting with lock_timeout, and caps the batch", () => {
    const body = current("purge_expired_organization_rooms");
    expect(body).toContain("set lock_timeout = '5s'");
    expect(body).toContain("for update of r skip locked");
    expect(body).toContain("if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'invalid_limit'");
    const runner = current("run_organization_purge");
    expect(runner).toMatch(/public\.purge_expired_organization_rooms\(25\)/);
    // A deadlock with a workspace-wide ban rolls back only the purge, never the Zoom expiry around it (round 11).
    expect(runner).toContain("exception when lock_not_available or deadlock_detected then");
  });
});

describe("one schedule: the purge rides askone-zoom-expiry through run_zoom_expiry()", () => {
  it("adds no second pg_cron schedule", () => {
    const statementsOnly = (sql: string) => sql.replace(/--.*$/gm, "");
    expect(statementsOnly(PURGE)).not.toMatch(/\bcron\./);
    expect(statementsOnly(REPEATING)).not.toMatch(/\bcron\./);
    expect(statementsOnly(read("20261226100000_active_rooms.sql"))).not.toMatch(/\bcron\./);
    // Prove the guard can fire on the original schedule migration.
    expect(statementsOnly(read("20261001120000_anonymous_zoom_rooms.sql"))).toMatch(/\bcron\.schedule\(/);
  });

  it("runs inside the newest run_zoom_expiry() without dropping its other cleanup duties", () => {
    const expiry = current("run_zoom_expiry");
    expect(expiry).toContain("public.run_organization_purge()");
    expect(expiry).toContain("public.expire_zoom_rooms()");
    expect(expiry).toContain("delete from public.mcp_calls");
    expect(expiry).toContain("delete from public.ai_name_usage");
    expect(expiry).toContain("delete from public.ai_dispatch_usage");
    expect(expiry).toContain("delete from public.answer_mail_usage");
    expect(expiry).toContain("delete from public.answer_mail_global_usage");
  });

  it("revokes public execution on all four created or replaced functions", () => {
    for (const signature of [
      "public.purge_expired_organization_rooms(integer, uuid)",
      "public.organization_purge_preview(uuid)",
      "public.run_organization_purge()",
      "public.run_zoom_expiry()",
    ]) {
      expect(PURGE).toContain(`revoke all on function ${signature} from public, anon, authenticated;`);
      expect(PURGE).toContain(`grant execute on function ${signature} to service_role;`);
    }
  });
});
