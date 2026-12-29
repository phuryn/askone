begin;
set local lock_timeout = '5s';

create or replace function public.set_room_schedule(
  p_workspace_id uuid, p_room_id uuid, p_demo_code text,
  p_starts_at timestamptz default null, p_starts_tz text default null,
  p_repeat text default null, p_auto_open boolean default null, p_carry_over boolean default null,
  p_active_limit integer default null
) returns public.rooms language plpgsql security invoker set search_path = '' as $$
declare
  v_room public.rooms;
  v_repeat text;
  v_auto boolean;
  v_now timestamptz;
  v_served_through timestamptz;
  v_anchor timestamp;
begin
  perform 1 from public.workspaces where id=p_workspace_id and kind='organization' for update;
  select r.* into v_room from public.rooms r
    join public.workspaces w on w.id=r.workspace_id
    where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization'
      and r.code is distinct from p_demo_code
      and not exists (select 1 from public.demo_room_resets d where d.room_id=r.id)
    for update of r;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;

  if (p_starts_at is null) <> (p_starts_tz is null)
    or (p_starts_at is not null and not pg_catalog.isfinite(p_starts_at))
    or (p_starts_tz is not null and not exists (
      select 1 from pg_catalog.pg_timezone_names where name=p_starts_tz
    ))
    or (p_repeat is not null and p_repeat not in ('none','week','2weeks'))
  then raise exception 'invalid_room_schedule' using errcode='PT400'; end if;

  v_repeat := case when p_starts_at is null then 'none' else coalesce(p_repeat, v_room.schedule_repeat) end;
  -- Decide under the opening locks. Saving a time already served must
  -- never leave the same occurrence due on the next visit.
  v_now := clock_timestamp();
  -- A repeat anchored in the past must skip the same early-opening
  -- window as a date submitted directly for this session.
  if p_starts_at is not null and v_room.status='open' then
    select s.started_at + interval '2 hours' into v_served_through
      from public.room_sessions s
      where s.room_id=v_room.id and s.id=v_room.current_session_id;
  end if;
  v_served_through := greatest(v_now, v_served_through);
  if p_starts_at <= v_served_through then
    if v_repeat='none' then
      if p_starts_at <= v_now then
        raise exception 'schedule_time_passed' using errcode='PT400';
      end if;
      raise exception 'schedule_session_running' using errcode='PT400';
    end if;

    -- Reuse the nominal wall time when editing an existing occurrence.
    if p_starts_at=v_room.starts_at and p_starts_tz=v_room.starts_tz and v_repeat=v_room.schedule_repeat then
      v_anchor := v_room.schedule_anchor;
    end if;
    v_anchor := coalesce(v_anchor,p_starts_at at time zone p_starts_tz);
    p_starts_at := public.next_room_occurrence(p_starts_at,p_starts_tz,v_anchor,v_repeat,v_served_through);
  end if;

  v_auto := p_starts_at is not null and coalesce(p_auto_open, v_room.starts_at is null or v_room.schedule_auto_open);
  if v_auto and v_room.status <> 'open' and not v_room.schedule_auto_open then
    perform public.require_room_slot(p_workspace_id,p_active_limit);
  end if;
  update public.rooms set starts_at=p_starts_at, starts_tz=p_starts_tz, schedule_repeat=v_repeat,
    schedule_auto_open=v_auto,
    purge_after=case when v_room.status='closed' then
      public.organization_room_deadline(v_room.closed_at,p_starts_at,v_auto,v_room.purge_after) end,
    schedule_carry_over=v_repeat <> 'none' and coalesce(p_carry_over, v_room.schedule_carry_over)
  where id=v_room.id returning * into v_room;
  -- record_room_session derives the anchor from the saved instant. If
  -- that occurrence fell in a spring gap, keep the original hour for the
  -- following weeks. An anchor-only update does not fire the trigger.
  if v_anchor is not null and v_room.schedule_anchor::time is distinct from v_anchor::time then
    update public.rooms set schedule_anchor=v_anchor where id=v_room.id returning * into v_room;
  end if;
  return v_room;
end; $$;

create or replace function public.prepare_room_with_cap(
  p_workspace_id uuid,p_code text,p_name text,p_moderated boolean,p_participant_cap integer,
  p_starts_at timestamptz default null,p_request_id uuid default null,
  p_prepared_limit integer default null,p_starts_tz text default null,
  p_moderation text default null,p_ai_allowance integer default null,
  p_branding boolean default false,p_answers_by_email boolean default null,
  p_active_limit integer default null,
  p_vote_limit integer default null,p_question_minutes integer default null
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare
  v_room public.rooms;
  v_count integer;
  v_moderation text;
  v_saved boolean;
  v_kind text;
  v_start jsonb := jsonb_build_array(extract(epoch from p_starts_at),p_starts_tz);
begin
  if p_participant_cap is null or p_participant_cap < 1 then raise exception 'invalid_limit'; end if;
  v_moderation := coalesce(p_moderation,case when p_moderated then 'manual' else 'none' end);
  if v_moderation not in ('none','manual','ai')
    or p_moderated is distinct from (v_moderation <> 'none') then raise exception 'invalid_moderation'; end if;
  if v_moderation='ai' and (p_ai_allowance is null or p_ai_allowance < 1) then raise exception 'invalid_limit'; end if;
  select last_answers_by_email,kind into v_saved,v_kind from public.workspaces
    where id=p_workspace_id and (kind='organization' or
      (p_answers_by_email is null and p_vote_limit is null and p_question_minutes is null)) for update;
  if not found then raise exception 'workspace_not_found' using errcode='PT404'; end if;
  if p_request_id is not null then
    select * into v_room from public.rooms where workspace_id=p_workspace_id and request_id=p_request_id for update;
    if found then
      if v_room.name is distinct from p_name or v_room.moderation is distinct from v_moderation
        or coalesce(v_room.prepare_creation_start,
          jsonb_build_array(extract(epoch from v_room.starts_at),v_room.starts_tz)) is distinct from v_start
      then raise exception 'request_conflict'; end if;
      return v_room;
    end if;
  end if;
  if p_prepared_limit is null or p_prepared_limit < 1 then raise exception 'invalid_limit'; end if;
  if p_starts_tz is not null and pg_catalog.char_length(p_starts_tz) not between 1 and 64 then raise exception 'invalid_starts_tz'; end if;
  -- New room takes a single start. Repeats are set through set_room_schedule.
  -- An elapsed start is still valid on a replay, handled above.
  if p_starts_at <= clock_timestamp() then
    raise exception 'schedule_time_passed' using errcode='PT400';
  end if;
  select count(*) into v_count from public.rooms where workspace_id=p_workspace_id and status='prepared';
  if v_count >= p_prepared_limit then raise exception 'prepared_room_limit_reached' using errcode='P0005'; end if;
  if v_kind='organization' and p_starts_at is not null then
    perform public.require_room_slot(p_workspace_id,p_active_limit);
  end if;
  insert into public.rooms(workspace_id,code,name,moderated,moderation,ai_question_allowance,
    status,opened_at,participant_cap,starts_at,starts_tz,request_id,branding_enabled,answers_by_email,
    vote_limit,question_minutes,schedule_auto_open,prepare_creation_start)
  values(p_workspace_id,p_code,p_name,v_moderation<>'none',v_moderation,
    case when v_moderation='ai' then p_ai_allowance else null end,
    'prepared',null,p_participant_cap,p_starts_at,p_starts_tz,p_request_id,coalesce(p_branding,false),coalesce(p_answers_by_email,false),
    p_vote_limit,p_question_minutes,v_kind='organization' and p_starts_at is not null,
    case when p_request_id is not null then v_start end)
    returning * into v_room;
  if p_answers_by_email is not null and p_answers_by_email is distinct from v_saved then
    update public.workspaces set last_answers_by_email=p_answers_by_email where id=p_workspace_id;
  end if;
  return v_room;
end; $$;

create or replace function public.api_create_room(
  p_workspace_id uuid,p_code text,p_name text,p_moderation text,p_open boolean,
  p_open_limit integer,p_prepared_limit integer,p_participant_cap integer,
  p_branding boolean,p_ai_allowance integer,p_request_id uuid,p_description text default null
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_payload jsonb; v_saved boolean;
begin
  select last_answers_by_email into v_saved from public.workspaces
    where id=p_workspace_id and kind='organization' for update;
  if not found then raise exception 'workspace_not_found' using errcode='PT404'; end if;
  if p_request_id is null or p_open is null or p_moderation is null or p_moderation not in ('none','manual','ai') then
    raise exception 'invalid_request';
  end if;
  v_payload := jsonb_build_object('name',p_name,'description',p_description,'moderation',p_moderation,'open',p_open);
  select * into v_room from public.rooms where workspace_id=p_workspace_id and request_id=p_request_id;
  if found then
    if v_room.api_creation_payload is distinct from v_payload then raise exception 'request_conflict'; end if;
    return v_room;
  end if;
  if p_open then
    v_room := public.open_room(p_workspace_id,p_code,p_name,p_participant_cap,p_open_limit,
      p_moderation<>'none',p_request_id,p_branding,p_moderation,p_ai_allowance,v_saved);
  else
    v_room := public.prepare_room_with_cap(p_workspace_id,p_code,p_name,p_moderation<>'none',
      p_participant_cap,null,p_request_id,p_prepared_limit,null,p_moderation,p_ai_allowance,p_branding,v_saved);
  end if;
  update public.rooms set description=p_description,api_creation_payload=v_payload
    where id=v_room.id returning * into v_room;
  return v_room;
end; $$;

revoke all on function public.set_room_schedule(uuid,uuid,text,timestamptz,text,text,boolean,boolean,integer),
  public.prepare_room_with_cap(uuid,text,text,boolean,integer,timestamptz,uuid,integer,text,text,integer,boolean,boolean,integer,integer,integer),
  public.api_create_room(uuid,text,text,text,boolean,integer,integer,integer,boolean,integer,uuid,text)
  from public, anon, authenticated;
grant execute on function public.set_room_schedule(uuid,uuid,text,timestamptz,text,text,boolean,boolean,integer),
  public.prepare_room_with_cap(uuid,text,text,boolean,integer,timestamptz,uuid,integer,text,text,integer,boolean,boolean,integer,integer,integer),
  public.api_create_room(uuid,text,text,text,boolean,integer,integer,integer,boolean,integer,uuid,text)
  to service_role;

commit;
