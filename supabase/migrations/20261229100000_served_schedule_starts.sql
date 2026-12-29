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
  if p_starts_at is not null and (p_starts_at <= v_now or
    (v_room.status='open' and exists (
      select 1 from public.room_sessions s
      where s.room_id=v_room.id and s.id=v_room.current_session_id
        and p_starts_at <= s.started_at + interval '24 hours'
    ))) then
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
    p_starts_at := public.next_room_occurrence(p_starts_at,p_starts_tz,v_anchor,v_repeat,v_now);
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

create or replace function public.open_using_reservation(
  p_workspace_id uuid, p_release_code text, p_expected_start timestamptz, p_expected_zone text,
  p_demo_code text, p_open_limit integer, p_participant_cap integer, p_branding boolean,
  p_room_id uuid default null, p_code text default null, p_name text default null,
  p_moderation text default null, p_request_id uuid default null,
  p_ai_allowance integer default null, p_answers_by_email boolean default null,
  p_vote_limit integer default null, p_question_minutes integer default null
) returns table(opened_code text, opened_name text, released_code text, released_name text,
  deletion_at timestamptz, release_zone text)
language plpgsql security invoker set search_path='' as $$
declare
  v_target public.rooms;
  v_holder public.rooms;
  v_needs_slot boolean;
begin
  perform 1 from public.workspaces where id=p_workspace_id and kind='organization' for update;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  if p_open_limit is null or p_open_limit < 1 then raise exception 'invalid_limit'; end if;

  if p_room_id is not null then
    select r.* into v_target from public.rooms r
      where r.workspace_id=p_workspace_id and r.id=p_room_id for update;
    if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
    if v_target.status not in ('prepared','open') then
      raise exception 'room_not_prepared' using errcode='P0002';
    end if;
    v_needs_slot := v_target.status='prepared' and not v_target.schedule_auto_open;
  else
    if p_request_id is null or p_code is null or p_name is null or p_moderation is null then
      raise exception 'invalid_creation';
    end if;
    v_needs_slot := not exists (select 1 from public.rooms r
      where r.workspace_id=p_workspace_id and r.request_id=p_request_id);
  end if;

  if v_needs_slot and (select count(*) from public.active_rooms(p_workspace_id)) = p_open_limit then
    select r.* into v_holder from public.rooms r
      where r.workspace_id=p_workspace_id and r.code=p_release_code
        and r.status in ('prepared','closed') and r.schedule_auto_open
        and r.starts_at=p_expected_start and r.starts_tz=p_expected_zone
        and r.code is distinct from p_demo_code
        and not exists (select 1 from public.demo_room_resets d where d.room_id=r.id)
      for update;
    if not found then raise exception 'reservation_changed' using errcode='PT409'; end if;
    -- Keep the exact occurrence, repeat, carry-over, zone and deletion floor.
    -- Releasing the locked reservation does not submit its start again,
    -- even if it came due while the host was choosing another room.
    update public.rooms set schedule_auto_open=false
      where id=v_holder.id and workspace_id=p_workspace_id returning * into v_holder;
    released_code := v_holder.code;
    released_name := v_holder.name;
    deletion_at := v_holder.purge_after;
    release_zone := v_holder.starts_tz;
  end if;

  -- The normal open checks capacity again. Any error rolls back the release.
  if p_room_id is not null then
    v_target := public.open_prepared_room(p_room_id,p_participant_cap,p_open_limit,p_branding);
  else
    v_target := public.open_room(p_workspace_id,p_code,p_name,p_participant_cap,p_open_limit,
      p_moderation <> 'none',p_request_id,p_branding,p_moderation,p_ai_allowance,p_answers_by_email,
      p_vote_limit,p_question_minutes);
  end if;
  opened_code := v_target.code;
  opened_name := v_target.name;
  return next;
end; $$;

revoke all on function public.set_room_schedule(uuid,uuid,text,timestamptz,text,text,boolean,boolean,integer),
  public.open_using_reservation(uuid,text,timestamptz,text,text,integer,integer,boolean,uuid,text,text,text,uuid,integer,boolean,integer,integer) from public, anon, authenticated;
grant execute on function public.set_room_schedule(uuid,uuid,text,timestamptz,text,text,boolean,boolean,integer),
  public.open_using_reservation(uuid,text,timestamptz,text,text,integer,integer,boolean,uuid,text,text,text,uuid,integer,boolean,integer,integer) to service_role;

commit;
