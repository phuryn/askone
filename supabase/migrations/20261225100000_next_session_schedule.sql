begin;
set local lock_timeout = '3s';

-- Existing starts remain manual. New schedules opt in when saved, including a
-- date supplied while creating an organization room.
alter table public.rooms
  add column schedule_repeat text not null default 'none',
  add column schedule_auto_open boolean not null default false,
  add column schedule_carry_over boolean not null default false,
  add constraint rooms_schedule_options_check check (
    schedule_repeat in ('none', 'week', '2weeks')
    and (not schedule_carry_over or schedule_repeat <> 'none')
    and (starts_at is not null or (schedule_repeat = 'none' and not schedule_auto_open))
  );

create or replace function public.prepare_room(
  p_workspace_id uuid,p_code text,p_name text,p_moderated boolean,
  p_starts_at timestamptz default null,p_request_id uuid default null,
  p_prepared_limit integer default null,p_starts_tz text default null,
  p_moderation text default null,p_ai_allowance integer default null,
  p_branding boolean default false,p_answers_by_email boolean default null
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare
  v_room public.rooms;
  v_count integer;
  v_moderation text;
  v_saved boolean;
  v_kind text;
begin
  v_moderation := coalesce(p_moderation,case when p_moderated then 'manual' else 'none' end);
  if v_moderation not in ('none','manual','ai')
    or p_moderated is distinct from (v_moderation <> 'none') then raise exception 'invalid_moderation'; end if;
  if v_moderation='ai' and (p_ai_allowance is null or p_ai_allowance < 1) then raise exception 'invalid_limit'; end if;
  select last_answers_by_email,kind into v_saved,v_kind from public.workspaces
    where id=p_workspace_id and (kind='organization' or p_answers_by_email is null) for update;
  if not found then raise exception 'workspace_not_found' using errcode='PT404'; end if;
  if p_request_id is not null then
    select * into v_room from public.rooms where workspace_id=p_workspace_id and request_id=p_request_id for update;
    if found then
      if v_room.name is distinct from p_name or v_room.moderation is distinct from v_moderation
        or v_room.starts_at is distinct from p_starts_at or v_room.starts_tz is distinct from p_starts_tz
      then raise exception 'request_conflict'; end if;
      return v_room;
    end if;
  end if;
  if p_prepared_limit is null or p_prepared_limit < 1 then raise exception 'invalid_limit'; end if;
  if p_starts_tz is not null and pg_catalog.char_length(p_starts_tz) not between 1 and 64 then raise exception 'invalid_starts_tz'; end if;
  select count(*) into v_count from public.rooms where workspace_id=p_workspace_id and status='prepared';
  if v_count >= p_prepared_limit then raise exception 'prepared_room_limit_reached' using errcode='P0005'; end if;
  insert into public.rooms(workspace_id,code,name,moderated,moderation,ai_question_allowance,
    status,opened_at,starts_at,starts_tz,request_id,branding_enabled,answers_by_email,schedule_auto_open)
  values(p_workspace_id,p_code,p_name,v_moderation<>'none',v_moderation,
    case when v_moderation='ai' then p_ai_allowance else null end,
    'prepared',null,p_starts_at,p_starts_tz,p_request_id,coalesce(p_branding,false),coalesce(p_answers_by_email,false),
    v_kind='organization' and p_starts_at is not null) returning * into v_room;
  if p_answers_by_email is not null and p_answers_by_email is distinct from v_saved then
    update public.workspaces set last_answers_by_email=p_answers_by_email where id=p_workspace_id;
  end if;
  return v_room;
end; $$;

-- The previous build still uses this signature during migration and deployment.
-- Clearing its Starts field also clears the options that depend on the date.
create or replace function public.update_prepared_room(
  p_room_id uuid, p_name text, p_starts_at timestamptz default null, p_starts_tz text default null
) returns public.rooms language plpgsql security invoker set search_path = '' as $$
declare v_room public.rooms;
begin
  select * into v_room from public.rooms where id=p_room_id for update;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  if v_room.status <> 'prepared' then raise exception 'room_not_prepared' using errcode='P0002'; end if;
  if p_starts_tz is not null and pg_catalog.char_length(p_starts_tz) not between 1 and 64 then
    raise exception 'invalid_starts_tz';
  end if;
  update public.rooms set name=p_name, starts_at=p_starts_at, starts_tz=p_starts_tz,
    schedule_repeat=case when p_starts_at is null then 'none' else v_room.schedule_repeat end,
    schedule_auto_open=p_starts_at is not null and v_room.schedule_auto_open,
    schedule_carry_over=p_starts_at is not null and v_room.schedule_carry_over
    where id=p_room_id returning * into v_room;
  return v_room;
end; $$;

create or replace function public.set_room_schedule(
  p_workspace_id uuid, p_room_id uuid, p_demo_code text,
  p_starts_at timestamptz default null, p_starts_tz text default null,
  p_repeat text default null, p_auto_open boolean default null, p_carry_over boolean default null
) returns public.rooms language plpgsql security invoker set search_path = '' as $$
declare
  v_room public.rooms;
  v_repeat text;
begin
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

  -- Check the same locked row as close/reopen and the retention job.
  if v_room.status='closed' and p_starts_at >= v_room.purge_after then
    raise exception 'schedule_after_purge' using errcode='PT409', detail=v_room.purge_after::text;
  end if;

  v_repeat := case when p_starts_at is null then 'none' else coalesce(p_repeat, v_room.schedule_repeat) end;
  update public.rooms set starts_at=p_starts_at, starts_tz=p_starts_tz, schedule_repeat=v_repeat,
    schedule_auto_open=p_starts_at is not null
      and coalesce(p_auto_open, case when v_room.starts_at is null then true else v_room.schedule_auto_open end),
    schedule_carry_over=v_repeat <> 'none' and coalesce(p_carry_over, v_room.schedule_carry_over)
  where id=v_room.id returning * into v_room;
  return v_room;
end; $$;

revoke all on function public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean,boolean) from public, anon, authenticated;
revoke all on function public.update_prepared_room(uuid,text,timestamptz,text) from public, anon, authenticated;
revoke all on function public.set_room_schedule(uuid,uuid,text,timestamptz,text,text,boolean,boolean) from public, anon, authenticated;
grant execute on function public.set_room_schedule(uuid,uuid,text,timestamptz,text,text,boolean,boolean) to service_role;

commit;
