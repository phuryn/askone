begin;

-- Null preserves provenance for existing rows and inserts from the released app.
alter table public.workspaces add column creation_origin text
  check (creation_origin is null
    or (kind = 'organization' and creation_origin in ('web','mcp_oauth'))
    or (kind = 'zoom' and creation_origin in ('zoom','google','chatgpt')));

create table public.mcp_oauth_admission (
  actor_hash text primary key check (actor_hash ~ '^[0-9a-f]{64}$'),
  window_start timestamptz not null,
  hits integer not null check (hits between 1 and 60)
);
create index mcp_oauth_admission_window_idx on public.mcp_oauth_admission (window_start,actor_hash);
alter table public.mcp_oauth_admission enable row level security;
revoke all on table public.mcp_oauth_admission from public, anon, authenticated;
grant select, insert, update, delete on table public.mcp_oauth_admission to service_role;

-- Fixed 60-second window per verified user, even without a workspace.
create function public.consume_mcp_oauth_admission(p_actor_hash text)
returns integer language plpgsql security invoker set search_path='' as $$
declare v_window public.mcp_oauth_admission; v_now timestamptz;
begin
  loop
    insert into public.mcp_oauth_admission(actor_hash,window_start,hits)
      values(p_actor_hash,clock_timestamp(),1) on conflict do nothing;
    if found then return 0; end if;
    select * into v_window from public.mcp_oauth_admission where actor_hash=p_actor_hash for update;
    -- The expiry job can remove an old key before the locking read.
    exit when found;
  end loop;
  v_now := clock_timestamp();
  if v_window.window_start + interval '60 seconds' <= v_now then
    update public.mcp_oauth_admission set window_start=v_now,hits=1 where actor_hash=p_actor_hash;
  elsif v_window.hits < 60 then
    update public.mcp_oauth_admission set hits=hits+1 where actor_hash=p_actor_hash;
  else
    return greatest(1, ceil(extract(epoch from v_window.window_start + interval '60 seconds' - v_now))::integer);
  end if;
  return 0;
end; $$;

create function public.prune_mcp_oauth_admission(p_now timestamptz, p_actor_hash text default null)
returns integer language plpgsql security invoker set search_path='' as $$
declare v_deleted integer;
begin
  delete from public.mcp_oauth_admission a using (
    select actor_hash from public.mcp_oauth_admission
    where window_start < p_now - interval '24 hours' and (p_actor_hash is null or actor_hash=p_actor_hash)
    order by window_start, actor_hash limit 10000 for update skip locked
  ) expired where a.actor_hash=expired.actor_hash;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end; $$;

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
  perform public.prune_mcp_oauth_admission(v_now);
  v_org := public.run_organization_purge();
  return v_rooms || jsonb_build_object('mcpCallsDeleted',v_calls,'organizationPurge',v_org);
end; $$;

-- Record the origin in the same transaction that starts the first room.
create function public.start_zoom_room_with_origin(
  p_user_hash text,p_user_day_hash text,p_ip_day_hash text,p_day date,
  p_code text,p_local_time text,p_request_id uuid,p_creation_origin text,p_confirm_room_id uuid default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_workspace public.workspaces; v_room public.rooms; v_previous public.rooms;
  v_now timestamptz; v_day date; v_limit text; v_questions integer;
begin
  if p_user_hash is null or p_user_hash !~ '^[0-9a-f]{64}$'
    or p_user_day_hash is null or p_user_day_hash !~ '^[0-9a-f]{64}$'
    or p_ip_day_hash is null or p_ip_day_hash !~ '^[0-9a-f]{64}$'
    or p_request_id is null or p_local_time is null or p_local_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or p_code is null or p_code !~ '^[A-Z0-9]{6}$' then raise exception 'invalid_zoom_start'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('askone:zoom:lifecycle',0));
  v_now := clock_timestamp(); v_day := (v_now at time zone 'UTC')::date;
  -- Daily HMACs are computed by the server; retry across UTC midnight rather
  -- than accidentally accepting yesterday's key into today's allowance.
  if p_day is distinct from v_day then raise exception 'zoom_day_changed'; end if;
  select * into v_workspace from public.workspaces where kind='zoom' and zoom_user_hash=p_user_hash for update;
  if found then
    perform public.expire_zoom_rooms(v_workspace.id);
    select * into v_workspace from public.workspaces where kind='zoom' and zoom_user_hash=p_user_hash for update;
  end if;
  -- IDs equal the request UUID. Replays remain safe after close or keep; a
  -- moved room is refused rather than starting another room with that intent.
  select * into v_room from public.rooms where id=p_request_id for update;
  if found then
    if v_workspace.id is null or v_room.workspace_id <> v_workspace.id
      or v_room.name is distinct from ('Q&A, ' || p_local_time) then raise exception 'request_conflict'; end if;
    return jsonb_build_object('kind','started','room',to_jsonb(v_room));
  end if;
  if exists(select 1 from public.zoom_start_usage where request_id=p_request_id) then raise exception 'request_conflict'; end if;
  select * into v_previous from public.rooms where workspace_id=v_workspace.id and status='open' for update;
  if found and p_confirm_room_id is distinct from v_previous.id then
    select count(*) into v_questions from public.questions where room_id=v_previous.id;
    return jsonb_build_object('kind','confirmation','room',jsonb_build_object(
      'id',v_previous.id,'code',v_previous.code,'name',v_previous.name,'questionCount',v_questions));
  end if;
  if (select count(*) from public.zoom_start_usage where day=v_day and user_day_hash=p_user_day_hash) >= 10 then v_limit := 'user';
  elsif (select count(*) from public.zoom_start_usage where day=v_day and ip_day_hash=p_ip_day_hash) >= 30 then v_limit := 'ip';
  elsif (select count(*) from public.zoom_start_usage where day=v_day) >= 500 then v_limit := 'global'; end if;
  if v_limit is not null then
    -- Returning a refusal commits inline expiry; raising would undo it.
    return jsonb_build_object('kind','limited','limit',v_limit,'retryAfter',greatest(1,
      ceil(extract(epoch from ((v_day+1)::timestamp at time zone 'UTC')-v_now))::integer));
  end if;
  if v_workspace.id is null then
    insert into public.workspaces(kind,zoom_user_hash,creation_origin) values('zoom',p_user_hash,p_creation_origin) returning * into v_workspace;
  end if;
  if v_previous.id is not null then
    update public.rooms set status='closed',closed_at=v_now,purge_after=v_now+interval '7 days' where id=v_previous.id;
    update public.surveys set status='closed',closed_at=v_now where room_id=v_previous.id and status='live';
  end if;
  insert into public.rooms(id,workspace_id,code,name,status,opened_at,participant_cap,
    moderated,moderation,ai_question_allowance,branding_enabled,request_id)
    values(p_request_id,v_workspace.id,p_code,'Q&A, ' || p_local_time,'open',v_now,100,true,'ai',1000,false,p_request_id)
    returning * into v_room;
  insert into public.zoom_start_usage(request_id,workspace_id,day,user_day_hash,ip_day_hash)
    values(p_request_id,v_workspace.id,v_day,p_user_day_hash,p_ip_day_hash);
  return jsonb_build_object('kind','started','room',to_jsonb(v_room));
end; $$;

-- Preserve the released RPC's name, arguments, defaults and results.
create or replace function public.start_zoom_room(
  p_user_hash text,p_user_day_hash text,p_ip_day_hash text,p_day date,
  p_code text,p_local_time text,p_request_id uuid,p_confirm_room_id uuid default null
) returns jsonb language sql security invoker set search_path='' as $$
  select public.start_zoom_room_with_origin(p_user_hash,p_user_day_hash,p_ip_day_hash,p_day,
    p_code,p_local_time,p_request_id,null,p_confirm_room_id);
$$;

revoke all on function public.consume_mcp_oauth_admission(text) from public, anon, authenticated;
revoke all on function public.prune_mcp_oauth_admission(timestamptz,text) from public, anon, authenticated;
revoke all on function public.run_zoom_expiry() from public, anon, authenticated;
revoke all on function public.start_zoom_room_with_origin(text,text,text,date,text,text,uuid,text,uuid) from public, anon, authenticated;
revoke all on function public.start_zoom_room(text,text,text,date,text,text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.consume_mcp_oauth_admission(text) to service_role;
grant execute on function public.prune_mcp_oauth_admission(timestamptz,text) to service_role;
grant execute on function public.run_zoom_expiry() to service_role;
grant execute on function public.start_zoom_room_with_origin(text,text,text,date,text,text,uuid,text,uuid) to service_role;
grant execute on function public.start_zoom_room(text,text,text,date,text,text,uuid,uuid) to service_role;

commit;
