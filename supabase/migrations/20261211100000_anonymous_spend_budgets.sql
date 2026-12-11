-- Dispatch accounting is separate from the existing question allowance.
-- These counters charge attempts, including timeouts and stale-claim recovery.
create table public.ai_dispatch_usage (
  day date not null,
  kind text not null check (kind in ('question', 'name')),
  count integer not null check (count > 0),
  primary key (day, kind)
);

create table public.ai_name_usage (
  day date not null,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  count integer not null check (count >= 0),
  primary key (day, workspace_id)
);
create index ai_name_usage_workspace_idx on public.ai_name_usage (workspace_id);

alter table public.ai_dispatch_usage enable row level security;
alter table public.ai_name_usage enable row level security;
revoke all on public.ai_dispatch_usage, public.ai_name_usage from public, anon, authenticated;
grant all on public.ai_dispatch_usage, public.ai_name_usage to service_role;

alter table public.questions
  add column ai_dispatch_claim_id uuid,
  add column ai_dispatch_expires_at timestamptz,
  add constraint questions_ai_dispatch_claim_shape check (
    (ai_dispatch_claim_id is null) = (ai_dispatch_expires_at is null)
  );

create or replace function public.reserve_ai_dispatch(p_kind text, p_day date)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  -- Assumption: 100,000 questions and 50,000 names globally per UTC day
  -- leave room for multiple 1,000-person events. At the 2026-09-21 measured
  -- per-call costs, those volumes cost about $1.96 and $0.90 respectively.
  v_limit integer := case p_kind when 'question' then 100000 when 'name' then 50000 end;
  v_count integer;
begin
  if v_limit is null or p_day is null then raise exception 'invalid_ai_dispatch_bucket'; end if;
  -- Once full, a flood only reads the counter. The upsert handles races at
  -- the boundary without ever allowing the total to exceed the limit.
  if exists (select 1 from public.ai_dispatch_usage
    where day = p_day and kind = p_kind and count >= v_limit) then return false; end if;
  insert into public.ai_dispatch_usage (day, kind, count) values (p_day, p_kind, 1)
    on conflict (day, kind) do update set count = public.ai_dispatch_usage.count + 1
    where public.ai_dispatch_usage.count < v_limit
    returning count into v_count;
  if v_count = v_limit then
    -- Log once for the UTC bucket, even if refusals continue all day.
    raise log 'askone_ai_dispatch_ceiling_reached kind=% day=%', p_kind, p_day;
  end if;
  return v_count is not null;
end; $$;

create or replace function public.reserve_name_screening(
  p_workspace_id uuid, p_room_id uuid, p_participant_id uuid
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  v_workspace uuid;
  v_day date;
  v_count integer;
  -- Assumption: ten screening attempts per attendee in a full 1,000-person
  -- Premium room leaves headroom for corrections and repeat sessions.
  v_limit constant integer := 10000;
begin
  -- Match keep's workspace-before-room order. Refuse an admission whose
  -- workspace changed while this action was in flight.
  perform 1 from public.workspaces where id = p_workspace_id for key share;
  if not found then return 'room_changed'; end if;
  perform public.lock_participant(p_room_id, p_participant_id);
  select workspace_id into v_workspace from public.rooms where id = p_room_id;
  if v_workspace is distinct from p_workspace_id then return 'room_changed'; end if;
  v_day := (clock_timestamp() at time zone 'UTC')::date;
  if exists (select 1 from public.ai_name_usage
    where day = v_day and workspace_id = v_workspace and count >= v_limit) then return 'workspace_limit'; end if;

  insert into public.ai_name_usage (day, workspace_id, count) values (v_day, v_workspace, 0)
    on conflict (day, workspace_id) do nothing;
  select count into v_count from public.ai_name_usage
    where day = v_day and workspace_id = v_workspace for update;
  if v_count >= v_limit then return 'workspace_limit'; end if;
  if not public.reserve_ai_dispatch('name', v_day) then return 'global_limit'; end if;
  update public.ai_name_usage set count = count + 1
    where day = v_day and workspace_id = v_workspace;
  return 'reserved';
end; $$;

-- Centralize the old completion/release semantics and fence them with the
-- claim identity. A worker finishing after recovery cannot apply or refund
-- the recovered worker's decision. Old deployed callers can finish unclaimed
-- rows through the existing signatures during the schema-first window.
create or replace function public.finish_ai_moderation_claim(
  p_room_id uuid, p_question_id uuid, p_claim_id uuid, p_status text default null,
  p_model text default null, p_probability numeric default null
) returns public.questions language plpgsql security invoker set search_path = '' as $$
declare v_q public.questions; v_room public.rooms;
begin
  if (p_status is not null and p_status not in ('pending', 'approved', 'hidden'))
    or (p_probability is not null and (p_probability < 0 or p_probability > 1)) then
    raise exception 'invalid_ai_verdict';
  end if;
  select * into v_room from public.rooms where id = p_room_id for share;
  select * into v_q from public.questions where id = p_question_id and room_id = p_room_id for update;
  if not found then raise exception 'question_not_moderatable' using errcode = 'P0002'; end if;
  if v_q.ai_dispatch_claim_id is distinct from p_claim_id or v_q.ai_decided_at is not null then return v_q; end if;

  if p_status is null then
    if v_q.ai_usage_day is not null then
      update public.ai_moderation_usage set count = greatest(count - 1, 0)
        where workspace_id = v_room.workspace_id and day = v_q.ai_usage_day;
      update public.questions set moderation_source = 'person', ai_usage_day = null,
        ai_dispatch_claim_id = null, ai_dispatch_expires_at = null
        where id = p_question_id returning * into v_q;
    end if;
    return v_q;
  end if;

  if v_q.ai_usage_day is null then raise exception 'question_not_moderatable' using errcode = 'P0002'; end if;
  update public.questions set
    status = case when status = 'pending' and moderation_source = 'ai' and v_room.moderation = 'ai' then p_status else status end,
    pinned = case when status = 'pending' and moderation_source = 'ai' and v_room.moderation = 'ai' and p_status <> 'approved' then false else pinned end,
    ai_model = nullif(p_model, ''), ai_probability = p_probability, ai_decided_at = now(),
    ai_dispatch_claim_id = null, ai_dispatch_expires_at = null
    where id = p_question_id returning * into v_q;
  return v_q;
end; $$;

create or replace function public.complete_ai_moderation(
  p_room_id uuid, p_question_id uuid, p_status text, p_model text default null, p_probability numeric default null
) returns public.questions language plpgsql security invoker set search_path = '' as $$
begin
  if p_status is null then raise exception 'invalid_ai_verdict'; end if;
  return public.finish_ai_moderation_claim(p_room_id, p_question_id, null, p_status, p_model, p_probability);
end; $$;

create or replace function public.release_ai_moderation(p_room_id uuid, p_question_id uuid)
returns public.questions language plpgsql security invoker set search_path = '' as $$
begin
  return public.finish_ai_moderation_claim(p_room_id, p_question_id, null);
end; $$;

create or replace function public.claim_ai_moderation(
  p_room_id uuid, p_question_id uuid, p_skip_provider boolean default false
) returns table (claim_id uuid, status text) language plpgsql security invoker set search_path = '' as $$
declare v_q public.questions; v_room public.rooms;
begin
  select * into v_room from public.rooms where id = p_room_id for share;
  select * into v_q from public.questions where id = p_question_id and room_id = p_room_id for update;
  if not found then return; end if;
  if v_room.status <> 'open' or v_room.moderation <> 'ai' or v_q.status <> 'pending'
    or v_q.moderation_source <> 'ai' or v_q.ai_usage_day is null
    or v_q.ai_decided_at is not null or v_q.ai_dispatch_expires_at > clock_timestamp() then
    return query select null::uuid, v_q.status::text;
    return;
  end if;

  if p_skip_provider is true then
    v_q := public.finish_ai_moderation_claim(p_room_id, p_question_id, v_q.ai_dispatch_claim_id);
  elsif public.reserve_ai_dispatch('question', (clock_timestamp() at time zone 'UTC')::date) then
    -- Assumption: 30 seconds comfortably covers the 2.5-second provider
    -- timeout plus dispatch and persistence, while allowing abandoned work
    -- to recover. Each recovered dispatch consumes its own global attempt.
    update public.questions set ai_dispatch_claim_id = gen_random_uuid(),
      ai_dispatch_expires_at = clock_timestamp() + interval '30 seconds'
      where id = p_question_id returning * into v_q;
    return query select v_q.ai_dispatch_claim_id, v_q.status::text;
    return;
  else
    v_q := public.finish_ai_moderation_claim(p_room_id, p_question_id, v_q.ai_dispatch_claim_id);
  end if;
  return query select null::uuid, v_q.status::text;
end; $$;

revoke all on function public.reserve_ai_dispatch(text, date),
  public.reserve_name_screening(uuid, uuid, uuid),
  public.finish_ai_moderation_claim(uuid, uuid, uuid, text, text, numeric),
  public.claim_ai_moderation(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.reserve_ai_dispatch(text, date),
  public.reserve_name_screening(uuid, uuid, uuid),
  public.finish_ai_moderation_claim(uuid, uuid, uuid, text, text, numeric),
  public.claim_ai_moderation(uuid, uuid, boolean)
  to service_role;

create or replace function public.reset_demo_room(p_code text,p_demo_code text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.rooms; v_room_id uuid; last_reset timestamptz; actors uuid[] := '{}'; actor uuid;
  q uuid; s public.surveys; options uuid[]; i integer; j integer;
  questions text[] := array['How do you decide which question to answer next?',
    'Can we collect questions before the session starts?', 'What would you try with your team?'];
begin
  -- p_demo_code is supplied by trusted server configuration. Public roles have
  -- no EXECUTE; neither the URL nor an anonymous request body can choose it.
  if p_demo_code is null or p_demo_code='' or upper(p_code) is distinct from p_demo_code then return false; end if;
  -- Fresh polls do not take a room row lock. If a due reset competes
  -- with a writer or another reset, the next poll can try again.
  select id into v_room_id from public.rooms where code=p_demo_code and status='open';
  if not found then return false; end if;
  select last_reset_at into last_reset from public.demo_room_resets where room_id=v_room_id;
  if last_reset > clock_timestamp()-interval '6 hours' then return false; end if;

  select * into r from public.rooms where id=v_room_id and code=p_demo_code for update skip locked;
  -- Never open a room or bypass an open-room allowance on a public read.
  if not found or r.status <> 'open' then return false; end if;
  select last_reset_at into last_reset from public.demo_room_resets where room_id=r.id;
  if last_reset > clock_timestamp()-interval '6 hours' then return false; end if;

  delete from public.questions where room_id=r.id; -- votes cascade
  delete from public.surveys where room_id=r.id; -- options and all answer kinds cascade
  -- Release admission capacity as well. Cookies still prove the same token;
  -- bans and per-actor rate limits are workspace-owned and intentionally stay.
  delete from public.participants where room_id=r.id;
  -- The clock the audience reads, restarted with the content it measures. The
  -- room's moderation mode is deliberately untouched (`20260921130000`).
  update public.rooms set opened_at=clock_timestamp() where id=r.id;
  for i in 1..6 loop
    insert into public.participants(room_id,token_hash)
      values(r.id,replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','')) returning id into actor;
    actors := array_append(actors,actor);
  end loop;
  for i in 1..3 loop
    insert into public.questions(room_id,participant_id,body,status,vote_count)
      values(r.id,actors[i],questions[i],'approved',7-i) returning id into q;
    for j in 1..(7-i) loop
      insert into public.votes(question_id,participant_id) values(q,actors[j]);
    end loop;
  end loop;
  s := public.create_survey(r.id,'What would make your next session better?','single',true,
    array['A ranked Q&A','Quick audience polls','Both together'],gen_random_uuid());
  perform public.launch_survey(s.id,r.id);
  select array_agg(id order by position) into options from public.survey_options where survey_id=s.id;
  for i in 1..6 loop
    insert into public.survey_answers(survey_id,participant_id,option_id,room_id,mode)
      values(s.id,actors[i],options[case when i<=3 then 3 when i<=5 then 1 else 2 end],r.id,'single');
  end loop;
  insert into public.demo_room_resets(room_id,last_reset_at) values(r.id,clock_timestamp())
    on conflict(room_id) do update set last_reset_at=excluded.last_reset_at,
      reset_count=public.demo_room_resets.reset_count+1;
  return true;
end; $$;
revoke all on function public.reset_demo_room(text,text) from public,anon,authenticated;
grant execute on function public.reset_demo_room(text,text) to service_role;

create or replace function public.log_mcp_call(
  p_source text, p_auth text, p_method text, p_status integer, p_outcome text, p_duration_ms integer,
  p_tool_name text default null, p_workspace_id uuid default null, p_actor text default null,
  p_clerk_user_id text default null, p_clerk_org_id text default null, p_client text default null,
  p_owner_hash text default null
) returns void language plpgsql security invoker set search_path = '' as $$
declare v_workspace uuid := p_workspace_id; v_org text := p_clerk_org_id;
begin
  -- A schema-first apply also bounds writes from the still-serving build.
  if p_auth = 'none' then return; end if;
  if v_workspace is null and p_source = 'chatgpt_mcp' and p_owner_hash ~ '^[0-9a-f]{64}$' then
    select w.id into v_workspace from public.workspaces w where w.kind = 'zoom' and w.zoom_user_hash = p_owner_hash;
  end if;
  if v_org is null and v_workspace is not null and p_auth in ('oauth', 'api_token') then
    select w.clerk_org_id into v_org from public.workspaces w where w.id = v_workspace;
  end if;
  insert into public.mcp_calls(source, auth, method, tool_name, workspace_id, actor, clerk_user_id,
    clerk_org_id, client, status, outcome, duration_ms)
  values (p_source, p_auth, p_method, p_tool_name, v_workspace, p_actor, p_clerk_user_id,
    v_org, p_client, p_status, p_outcome, p_duration_ms);
end; $$;

revoke all on function public.log_mcp_call(text,text,text,integer,text,integer,text,uuid,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.log_mcp_call(text,text,text,integer,text,integer,text,uuid,text,text,text,text,text) to service_role;


create or replace function public.run_zoom_expiry()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_slot timestamptz; v_inserted integer; v_now timestamptz := clock_timestamp(); v_calls integer; v_rooms jsonb;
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
  return v_rooms || jsonb_build_object('mcpCallsDeleted',v_calls);
end; $$;

revoke all on function public.run_zoom_expiry() from public,anon,authenticated;
grant execute on function public.run_zoom_expiry() to service_role;
