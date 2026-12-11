-- Organization-room retention (L50, 2026-12-11; replaces the reverted
-- 20261007150000 draft on a newer timestamp so it applies cleanly to both
-- development, where those objects exist, and production, where none do).
--
-- Closing an organization room stamps purge_after = closed_at + 30 days
-- (close_room; keep_zoom_rooms for rooms kept from Zoom, Meet, Slides or
-- ChatGPT); reopening clears closed_at and purge_after (reopen_room). This
-- migration defines the bounded purge, its read-only preview, and the hourly
-- runner, and wires the runner into the existing 15-minute run_zoom_expiry()
-- job (askone-zoom-expiry) — no second pg_cron schedule (AGENTS.md § 1.2).
--
-- What a purge deletes: a room whose workspace kind is 'organization', whose
-- status is 'closed', whose purge_after is set and has passed, and that has no
-- row in demo_room_resets. Never an open or prepared room, never a null date,
-- never an anonymous Zoom/Meet/Slides/ChatGPT room (expire_zoom_rooms owns
-- those), never a legacy personal-workspace room, and never a room recorded as
-- the resetting demo room (even if an admin closes it). Note: DEMO_ROOM_CODE
-- lives in app configuration rather than Postgres; once reset_demo_room has
-- run on the demo room, demo_room_resets marks it for pg_cron.
--
-- Children go through the existing ON DELETE CASCADE foreign keys:
-- participants, questions (with comments and AI metadata), votes, surveys
-- (choice, quiz via deferrable initially deferred surveys_correct_option_fkey,
-- rating, word_cloud), survey_options, survey_answers, survey_text_answers and
-- close_emails (the close-time Q&A snapshot). A surviving copy made by
-- Duplicate keeps everything of its own with duplicated_from set null.
--
-- What stays, because it belongs to the workspace or lives outside the room:
-- workspaces, participant_bans, participant_name_blocks, api_tokens,
-- workspace_logos, workspace_brand, ai_moderation_usage, ai_name_usage (pruned
-- after two UTC days by run_zoom_expiry), action_limits, mcp_calls (13-month
-- retention in run_zoom_expiry), and external invoices/billing details.
--
-- Deploy window: none. All functions use create or replace with existing
-- signatures, job_runs.result is nullable, and job_runs_job_check widens.

-- The job ledger accepts the organization-purge entry and records per-run
-- counts only: never room ids, names or content. zoom-expiry leaves it null.
alter table public.job_runs drop constraint if exists job_runs_job_check;
alter table public.job_runs add constraint job_runs_job_check
  check (job in ('zoom-expiry', 'organization-purge'));
alter table public.job_runs add column if not exists result jsonb;

-- Notice before the first deletion (round 11). Until this release the privacy
-- page said the sweep was not running and the console showed no date, so a
-- room already past purge_after would otherwise be deleted within hours of
-- the rule being published. Every organization room closed now gets at least
-- 30 days from the
-- moment this applies; OrganizationRetention says so on every page that states
-- the rule. A room closed later is stamped closed_at + 30 days as usual.
update public.rooms r set purge_after = now() + interval '30 days'
  where r.status = 'closed' and r.purge_after < now() + interval '30 days'
    and exists (select 1 from public.workspaces w where w.id = r.workspace_id and w.kind = 'organization');

-- Deletes at most p_limit expired organization rooms, oldest deadline first,
-- in one transaction. There is no default batch: the caller states how much
-- one run may delete (AGENTS.md § 1.1, a missing quota is an error). A room
-- another transaction holds — a reopen racing the deadline, a moderator's
-- write — is skipped rather than waited on, and the row lock is taken before
-- the delete so a reopen that commits first makes the room no longer match.
-- lock_timeout bounds waiting on a locked child row; a timed-out run deletes
-- nothing and the next run retries. p_workspace_id only narrows (tests or a
-- manual single-workspace drain).
create or replace function public.purge_expired_organization_rooms(p_limit integer, p_workspace_id uuid default null)
returns jsonb language plpgsql security invoker set search_path = '' set lock_timeout = '5s' as $$
declare v_now timestamptz := clock_timestamp(); v_deleted integer;
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'invalid_limit'; end if;
  with due as (
    select r.id from public.rooms r
      where r.status = 'closed' and r.purge_after is not null and r.purge_after <= v_now
        and exists (select 1 from public.workspaces w where w.id = r.workspace_id and w.kind = 'organization')
        and not exists (select 1 from public.demo_room_resets d where d.room_id = r.id)
        and (p_workspace_id is null or r.workspace_id = p_workspace_id)
      order by r.purge_after, r.id
      limit p_limit
      for update of r skip locked
  )
  delete from public.rooms r using due where r.id = due.id;
  get diagnostics v_deleted = row_count;
  -- A full batch means another run may find more; a manual drain repeats until false.
  return jsonb_build_object('deleted', v_deleted, 'more', v_deleted = p_limit);
end; $$;

-- Read-only: what the purge would delete if it ran now. The same predicate as
-- above, kept beside it; the unit and integration suites prove the two agree.
create or replace function public.organization_purge_preview(p_workspace_id uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with due as (
    select r.id, r.workspace_id, r.purge_after from public.rooms r
      where r.status = 'closed' and r.purge_after is not null and r.purge_after <= now()
        and exists (select 1 from public.workspaces w where w.id = r.workspace_id and w.kind = 'organization')
        and not exists (select 1 from public.demo_room_resets d where d.room_id = r.id)
        and (p_workspace_id is null or r.workspace_id = p_workspace_id)
  )
  select jsonb_build_object(
    'rooms', (select count(*) from due),
    'workspaces', (select count(distinct workspace_id) from due),
    'oldestPurgeAfter', (select min(purge_after) from due),
    'questions', (select count(*) from public.questions q where q.room_id in (select id from due)),
    'participants', (select count(*) from public.participants p where p.room_id in (select id from due)),
    'surveys', (select count(*) from public.surveys s where s.room_id in (select id from due)));
$$;

-- Hourly gate invoked by run_zoom_expiry(): one job_runs slot per UTC hour
-- makes the other three 15-minute ticks and any retry a no-op, and 25 rooms an
-- hour drains 600 a day while clearing an initial backlog politely. The ledger
-- keeps 30 days of per-run counts. Catching lock_not_available or
-- deadlock_detected (a ban locks one participant's questions across the
-- workspace's rooms in id order while the cascade takes them in its own; round
-- 11) rolls back only this subtransaction, leaving the hourly slot unclaimed so
-- the next 15-minute tick retries, and never aborts run_zoom_expiry()'s Zoom or
-- usage-log duties.
create or replace function public.run_organization_purge()
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare v_now timestamptz := clock_timestamp(); v_slot timestamptz; v_inserted integer; v_result jsonb;
begin
  v_slot := pg_catalog.date_trunc('hour', v_now);
  begin
    insert into public.job_runs(job, slot) values ('organization-purge', v_slot) on conflict do nothing;
    get diagnostics v_inserted = row_count;
    if v_inserted = 0 then return jsonb_build_object('skipped', true); end if;
    delete from public.job_runs where job = 'organization-purge' and slot < v_now - interval '30 days';
    v_result := public.purge_expired_organization_rooms(25);
    update public.job_runs set result = v_result where job = 'organization-purge' and slot = v_slot;
    return v_result;
  exception when lock_not_available or deadlock_detected then
    return jsonb_build_object('lockTimeout', true);
  end;
end; $$;

-- Based verbatim on 20261211100000_anonymous_spend_budgets.sql, adding the
-- hourly organization-room purge on the single askone-zoom-expiry schedule.
create or replace function public.run_zoom_expiry()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_slot timestamptz; v_inserted integer; v_now timestamptz := clock_timestamp(); v_calls integer; v_rooms jsonb; v_org jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('askone:zoom:lifecycle',0));
  v_slot := pg_catalog.date_trunc('hour',v_now) + pg_catalog.floor(extract(minute from v_now)/15)*interval '15 minutes';
  insert into public.job_runs(job,slot) values('zoom-expiry',v_slot) on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted=0 then return jsonb_build_object('skipped',true); end if;
  delete from public.job_runs where job='zoom-expiry' and slot < v_now-interval '7 days';
  delete from public.mcp_calls where id in (select c.id from public.mcp_calls c
    where c.called_at < v_now - interval '13 months' order by c.called_at limit 10000);
  get diagnostics v_calls = row_count;
  v_rooms := public.expire_zoom_rooms();
  -- Assumption: keep today and the previous UTC day for incident inspection.
  -- Bound workspace deletions per run as for the existing API log cleanup.
  delete from public.ai_name_usage u where (u.day, u.workspace_id) in (
    select n.day, n.workspace_id from public.ai_name_usage n
    where n.day < (v_now at time zone 'UTC')::date - 1 order by n.day, n.workspace_id limit 10000
  );
  delete from public.ai_dispatch_usage where day < (v_now at time zone 'UTC')::date - 1;
  v_org := public.run_organization_purge();
  return v_rooms || jsonb_build_object('mcpCallsDeleted',v_calls,'organizationPurge',v_org);
end; $$;

revoke all on function public.purge_expired_organization_rooms(integer, uuid) from public, anon, authenticated;
revoke all on function public.organization_purge_preview(uuid) from public, anon, authenticated;
revoke all on function public.run_organization_purge() from public, anon, authenticated;
revoke all on function public.run_zoom_expiry() from public, anon, authenticated;
grant execute on function public.purge_expired_organization_rooms(integer, uuid) to service_role;
grant execute on function public.organization_purge_preview(uuid) to service_role;
grant execute on function public.run_organization_purge() to service_role;
grant execute on function public.run_zoom_expiry() to service_role;
