begin;
set local lock_timeout = '5s';

-- This log deliberately has no FK. Avoid scanning 13 months of traffic
-- while holding the same lifecycle lock as Keep and scheduled cleanup.
create index if not exists mcp_calls_workspace_idx on public.mcp_calls(workspace_id)
  where workspace_id is not null;
create index if not exists mcp_calls_org_idx on public.mcp_calls(clerk_org_id)
  where clerk_org_id is not null;
create index if not exists mcp_calls_user_idx on public.mcp_calls(clerk_user_id)
  where clerk_user_id is not null;

-- Based on 20261211100000. Next writes this log after the response. A
-- workspace-bound host call must either commit before deletion or find the
-- workspace gone. Keep anonymous history independent of Zoom expiry.
create or replace function public.log_mcp_call(
  p_source text, p_auth text, p_method text, p_status integer, p_outcome text, p_duration_ms integer,
  p_tool_name text default null, p_workspace_id uuid default null, p_actor text default null,
  p_clerk_user_id text default null, p_clerk_org_id text default null, p_client text default null,
  p_owner_hash text default null
) returns void language plpgsql security invoker set search_path = '' as $$
declare v_workspace uuid := p_workspace_id; v_org text := p_clerk_org_id;
begin
  if p_auth = 'none' then return; end if;
  if v_workspace is null and p_source = 'chatgpt_mcp' and p_owner_hash ~ '^[0-9a-f]{64}$' then
    select w.id into v_workspace from public.workspaces w where w.kind = 'zoom' and w.zoom_user_hash = p_owner_hash;
  end if;
  if v_workspace is not null and p_auth in ('oauth', 'api_token') then
    select coalesce(p_clerk_org_id, w.clerk_org_id) into v_org
      from public.workspaces w where w.id = v_workspace for key share;
    if not found then return; end if;
  end if;
  insert into public.mcp_calls(source, auth, method, tool_name, workspace_id, actor, clerk_user_id,
    clerk_org_id, client, status, outcome, duration_ms)
  values (p_source, p_auth, p_method, p_tool_name, v_workspace, p_actor, p_clerk_user_id,
    v_org, p_client, p_status, p_outcome, p_duration_ms);
end; $$;

-- One account-wide Stop path. An inbox link can only stop its original
-- group. A verified account deletion also covers never-mailed follows,
-- which have no Stop hash. Neither path touches questions or send receipts.
create or replace function public.stop_account_follows(
  p_clerk_user_id text default null, p_stop_hash text default null
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare v_user text := p_clerk_user_id; v_group uuid; v_rooms uuid[];
begin
  if pg_catalog.num_nonnulls(p_clerk_user_id, p_stop_hash) <> 1 then return false; end if;
  if p_stop_hash is not null then
    select clerk_user_id, group_id into v_user, v_group from public.answer_follows
      where stop_hash = p_stop_hash limit 1;
    if not found then return false; end if;
  end if;

  -- As in 20261217170000, lock rooms in UUID order before the account.
  select array_agg(locked.id) into v_rooms from (
    select r.id from public.rooms r where r.id in (
      select f.room_id from public.answer_follows f where f.clerk_user_id = v_user
        and (v_group is null or f.group_id = v_group)
    ) order by r.id for update of r
  ) locked;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('askone:follow:' || v_user, 0));
  if exists (
    select 1 from public.answer_follows f where f.clerk_user_id = v_user
      and (v_group is null or f.group_id = v_group)
      and not (f.room_id = any(coalesce(v_rooms, '{}'::uuid[])))
  ) then
    raise exception 'retry_stop' using errcode = '40001';
  end if;

  -- confirm_follow spends the ticket in the same transaction. Even if a
  -- proof still coexists, only the matching participant and room link it
  -- to this account. Unconfirmed anonymous tickets have no Clerk identity.
  if p_clerk_user_id is not null then
    delete from public.follow_tickets t using public.answer_follows f
      where f.clerk_user_id = v_user and t.participant_id = f.participant_id and t.room_id = f.room_id;
  end if;
  delete from public.answer_follows f where f.clerk_user_id = v_user
    and (p_clerk_user_id is not null or (f.group_id = v_group and f.stop_hash = p_stop_hash));
  return found;
end; $$;

create or replace function public.stop_answer_mail(p_stop_hash text)
returns boolean language sql security invoker set search_path = '' as $$
  select public.stop_account_follows(p_stop_hash => p_stop_hash);
$$;

-- Only the verified event supplies the subject. Neither workspace IDs
-- nor membership claims are accepted. A missing workspace is normal on
-- replay and does not imply the separate usage log is empty.
create or replace function public.delete_clerk_data(
  p_clerk_org_id text default null, p_clerk_user_id text default null, p_demo_code text default null
) returns text language plpgsql security invoker set search_path = '' set lock_timeout = '5s' as $$
declare v_workspace uuid;
begin
  if pg_catalog.num_nonnulls(p_clerk_org_id, p_clerk_user_id) <> 1
      or p_clerk_org_id !~ '^org_[a-zA-Z0-9_-]+$'
      or p_clerk_user_id !~ '^user_[a-zA-Z0-9_-]+$' then
    raise exception 'invalid_deletion_subject' using errcode = '22023';
  end if;

  -- run_zoom_expiry takes this before run_organization_purge. As for Keep,
  -- lock the workspace before its rooms. Never skip a busy room here:
  -- a lock timeout rolls back the entire delivery for a webhook retry.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('askone:zoom:lifecycle', 0));
  select w.id into v_workspace from public.workspaces w
    where (w.kind = 'organization' and w.clerk_org_id = p_clerk_org_id)
       or (w.kind = 'personal' and w.clerk_user_id = p_clerk_user_id)
    for update of w;
  if v_workspace is not null then
    perform r.id from public.rooms r where r.workspace_id = v_workspace order by r.id for update of r;
    -- Check again after waiting for any concurrent reset. Configuration
    -- also protects a demo that has never been opened or reset.
    if exists (
      select 1 from public.rooms r where r.workspace_id = v_workspace
        and (r.code = p_demo_code or exists (select 1 from public.demo_room_resets d where d.room_id = r.id))
    ) then return 'demo_protected'; end if;
  end if;

  delete from public.mcp_calls where workspace_id = v_workspace or clerk_org_id = p_clerk_org_id;
  delete from public.workspaces where id = v_workspace;
  if p_clerk_user_id is not null then
    perform public.stop_account_follows(p_clerk_user_id => p_clerk_user_id);
    update public.participant_bans set banned_by = 'deleted' where banned_by = p_clerk_user_id;
    update public.mcp_calls set clerk_user_id = null where clerk_user_id = p_clerk_user_id;
  end if;
  return 'ok';
end; $$;

revoke all on function public.log_mcp_call(text,text,text,integer,text,integer,text,uuid,text,text,text,text,text),
  public.stop_account_follows(text,text), public.stop_answer_mail(text), public.delete_clerk_data(text,text,text)
  from public, anon, authenticated;
grant execute on function public.log_mcp_call(text,text,text,integer,text,integer,text,uuid,text,text,text,text,text),
  public.stop_account_follows(text,text), public.stop_answer_mail(text), public.delete_clerk_data(text,text,text)
  to service_role;

commit;
