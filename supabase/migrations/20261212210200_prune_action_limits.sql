-- One transaction: the Supabase CLI (3.x) adds none, and a partial apply
-- would leave this file half-applied with no ledger row.
begin;

-- Every consume_action_limit surface uses the same fixed 60-second window.
-- Keep a day so regularly used keys can roll over without deletion/reinsertion.
-- The workspace argument lets an isolated fixture exercise the same cleanup.
create function public.prune_action_limits(p_now timestamptz, p_workspace_id uuid default null)
returns integer language plpgsql security invoker set search_path='' as $$
declare v_deleted integer; v_cutoff timestamptz := p_now - interval '24 hours';
begin
  with expired as (
    select workspace_id, actor_hash, surface from public.action_limits
    where window_start < v_cutoff and (p_workspace_id is null or workspace_id=p_workspace_id)
    order by window_start, workspace_id, actor_hash, surface
    limit 10000 for update skip locked
  )
  delete from public.action_limits a using expired e
    where a.workspace_id=e.workspace_id and a.actor_hash=e.actor_hash and a.surface=e.surface;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end; $$;

-- Cleanup can remove an expired key between the insert's conflict and the
-- locking read. Retry that insert so the first action still consumes a hit.
create or replace function public.consume_action_limit(
  p_workspace_id uuid, p_actor_hash text, p_surface text, p_limit integer
) returns integer language plpgsql security invoker set search_path='' as $$
declare v_row public.action_limits; v_now timestamptz := clock_timestamp();
begin
  if p_limit < 1 or p_limit > 600 or char_length(p_surface) > 40 then
    raise exception 'invalid_limit';
  end if;
  loop
    insert into public.action_limits(workspace_id, actor_hash, surface, window_start)
      values(p_workspace_id, p_actor_hash, p_surface, v_now)
      on conflict do nothing;
    if found then return 0; end if;
    select * into v_row from public.action_limits
      where workspace_id=p_workspace_id and actor_hash=p_actor_hash and surface=p_surface for update;
    exit when found;
  end loop;
  if v_row.window_start + interval '60 seconds' <= v_now then
    update public.action_limits set window_start=v_now, hits=1
      where workspace_id=p_workspace_id and actor_hash=p_actor_hash and surface=p_surface;
    return 0;
  end if;
  if v_row.hits >= p_limit then
    return greatest(1, ceil(extract(epoch from v_row.window_start + interval '60 seconds' - v_now))::integer);
  end if;
  update public.action_limits set hits=hits+1
    where workspace_id=p_workspace_id and actor_hash=p_actor_hash and surface=p_surface;
  return 0;
end; $$;

-- Keep the existing expiry schedule and all of its other cleanup duties.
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
  perform public.prune_action_limits(v_now);
  v_org := public.run_organization_purge();
  return v_rooms || jsonb_build_object('mcpCallsDeleted',v_calls,'organizationPurge',v_org);
end; $$;

revoke all on function public.prune_action_limits(timestamptz,uuid) from public, anon, authenticated;
revoke all on function public.consume_action_limit(uuid,text,text,integer) from public, anon, authenticated;
revoke all on function public.run_zoom_expiry() from public, anon, authenticated;
grant execute on function public.prune_action_limits(timestamptz,uuid) to service_role;
grant execute on function public.consume_action_limit(uuid,text,text,integer) to service_role;
grant execute on function public.run_zoom_expiry() to service_role;

commit;
