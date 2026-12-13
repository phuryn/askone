-- One transaction: the Supabase CLI (3.x) adds none, and a partial apply
-- would leave this file half-applied with no ledger row.
begin;

-- Keep the existing hourly runner and add legacy personal rooms to its scope.
-- The partial index supports both the bounded purge and the overdue probe.
create index rooms_closed_purge_after_idx on public.rooms (purge_after, id)
  where status = 'closed' and purge_after is not null;

create or replace function public.purge_expired_organization_rooms(p_limit integer, p_workspace_id uuid default null)
returns jsonb language plpgsql security invoker set search_path = '' set lock_timeout = '5s' as $$
declare v_now timestamptz := clock_timestamp(); v_deleted integer;
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'invalid_limit'; end if;
  with due as (
    select r.id from public.rooms r
      where r.status = 'closed' and r.purge_after is not null and r.purge_after <= v_now
        and exists (select 1 from public.workspaces w where w.id = r.workspace_id and w.kind in ('organization', 'personal'))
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
        and exists (select 1 from public.workspaces w where w.id = r.workspace_id and w.kind in ('organization', 'personal'))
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

-- One cheap read for /health/jobs, even when both jobs are healthy. A recent
-- expiry slot cannot mask an overdue room. The monitor needs no room details.
create function public.cleanup_job_health()
returns table(zoom_expiry_slot timestamptz, organization_purge_overdue boolean)
language sql stable security invoker set search_path = '' as $$
  select (select j.slot from public.job_runs j where j.job = 'zoom-expiry' order by j.slot desc limit 1),
    exists (
      select 1 from public.rooms r
        where r.status = 'closed' and r.purge_after is not null and r.purge_after < now() - interval '2 hours'
          and exists (select 1 from public.workspaces w where w.id = r.workspace_id and w.kind in ('organization', 'personal'))
          and not exists (select 1 from public.demo_room_resets d where d.room_id = r.id)
    );
$$;

revoke all on function public.purge_expired_organization_rooms(integer, uuid) from public, anon, authenticated;
revoke all on function public.organization_purge_preview(uuid) from public, anon, authenticated;
revoke all on function public.cleanup_job_health() from public, anon, authenticated;
grant execute on function public.purge_expired_organization_rooms(integer, uuid) to service_role;
grant execute on function public.organization_purge_preview(uuid) to service_role;
grant execute on function public.cleanup_job_health() to service_role;

commit;
