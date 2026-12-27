begin;
set local lock_timeout = '5s';
-- The constraint change, room writes and backfill must agree at cutover.
lock table public.rooms in access exclusive mode;

-- A one-off date may already have promised a later deadline in this closure.
-- Keep that promise while purge_after is null without widening public.rooms,
-- the return type of the deployed room RPCs. Reopening ends the promise.
create table if not exists public.room_purge_floors (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  previous_purge_after timestamptz not null
);
alter table public.room_purge_floors enable row level security;
revoke all on table public.room_purge_floors from public, anon, authenticated;
grant select, insert, update, delete on table public.room_purge_floors to service_role;

-- Preserve the original check except that a dated repeat can be closed
-- without a deadline. The trigger below scopes the exception to organizations.
alter table public.rooms drop constraint rooms_closed_has_times;
alter table public.rooms add constraint rooms_closed_has_times check (
  (status = 'closed') = (closed_at is not null and purge_after is not null)
  or (status = 'closed' and closed_at is not null and starts_at is not null
      and schedule_repeat in ('week', '2weeks'))
);

-- Apply the exception under the same row lock as close, schedule changes,
-- Keep and reopening. The existing writers still calculate one-off deadlines.
-- Run after record_room_session, which may advance a schedule on opening.
create or replace function public.retain_repeating_room()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_was_repeating boolean := tg_op = 'UPDATE' and old.status = 'closed'
    and old.starts_at is not null and old.schedule_repeat in ('week', '2weeks');
  v_repeating boolean := new.status = 'closed'
    and new.starts_at is not null and new.schedule_repeat in ('week', '2weeks');
  v_previous timestamptz;
begin
  if not v_was_repeating and not v_repeating then return new; end if;
  if not exists (select 1 from public.workspaces w where w.id = new.workspace_id and w.kind = 'organization')
    or exists (select 1 from public.demo_room_resets d where d.room_id = new.id)
  then return new; end if;

  if v_repeating then
    -- Save only a deadline already granted, never the provisional date that
    -- close_room or set_room_schedule just computed for a repeating session.
    if tg_op = 'UPDATE' and old.status = 'closed' and old.workspace_id = new.workspace_id
      and old.purge_after is not null then
      insert into public.room_purge_floors as f (room_id, previous_purge_after)
        values (old.id, old.purge_after)
        on conflict (room_id) do update set previous_purge_after =
          greatest(f.previous_purge_after, excluded.previous_purge_after);
    end if;
    new.purge_after := null;
  else
    delete from public.room_purge_floors where room_id = old.id
      returning previous_purge_after into v_previous;
    if new.status = 'closed' then
      -- Only the transition out of a repeat starts another 30 days.
      new.purge_after := public.organization_room_deadline(
        greatest(clock_timestamp(), new.closed_at), new.starts_at, new.schedule_auto_open,
        greatest(v_previous, old.purge_after));
    else
      new.purge_after := null;
    end if;
  end if;
  return new;
end; $$;

revoke all on function public.retain_repeating_room() from public, anon, authenticated;
grant execute on function public.retain_repeating_room() to service_role;

create or replace trigger retain_repeating_room
  before insert or update of status, workspace_id, starts_at, schedule_repeat, schedule_auto_open, purge_after
  on public.rooms for each row execute function public.retain_repeating_room();

-- The trigger remembers the old deadline even for a missed occurrence.
update public.rooms r set purge_after = null
  where r.status = 'closed' and r.purge_after is not null
    and r.starts_at is not null and r.schedule_repeat in ('week', '2weeks')
    and exists (select 1 from public.workspaces w where w.id = r.workspace_id and w.kind = 'organization')
    and not exists (select 1 from public.demo_room_resets d where d.room_id = r.id);

-- Like open_due_room, a visit to Rooms must allow a null deadline.
create or replace function public.open_due_workspace_rooms(
  p_workspace_id uuid,p_demo_code text,p_participant_cap integer,
  p_branding boolean,p_ai_allowance integer
) returns void language plpgsql security invoker set search_path='' as $$
declare v_room record; v_now timestamptz := clock_timestamp();
begin
  for v_room in
    select id,starts_at from public.rooms where workspace_id=p_workspace_id
      and schedule_auto_open and starts_at<=v_now and code is distinct from p_demo_code
      and (status<>'closed' or purge_after is null or purge_after>v_now)
      and not exists (select 1 from public.demo_room_resets d where d.room_id=rooms.id)
    order by starts_at,id
  loop
    perform public.open_due_room(p_workspace_id,v_room.id,v_room.starts_at,p_demo_code,
      p_participant_cap,p_branding,p_ai_allowance);
  end loop;
end; $$;

-- Even a stale deadline cannot make a repeating organization room eligible.
-- rooms_schedule_options_check requires a date for either repeat. Personal
-- rooms still use their recorded deadline. Preview and health agree with purge.
create or replace function public.purge_expired_organization_rooms(p_limit integer, p_workspace_id uuid default null)
returns jsonb language plpgsql security invoker set search_path = '' set lock_timeout = '5s' as $$
declare v_now timestamptz := clock_timestamp(); v_deleted integer;
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'invalid_limit'; end if;
  with due as (
    select r.id from public.rooms r
      where r.status = 'closed' and r.purge_after is not null and r.purge_after <= v_now
        and exists (select 1 from public.workspaces w where w.id = r.workspace_id
          and (w.kind = 'personal' or (w.kind = 'organization' and r.schedule_repeat = 'none')))
        and not exists (select 1 from public.demo_room_resets d where d.room_id = r.id)
        and (p_workspace_id is null or r.workspace_id = p_workspace_id)
      order by r.purge_after, r.id
      limit p_limit
      for update of r skip locked
  )
  delete from public.rooms r using due where r.id = due.id;
  get diagnostics v_deleted = row_count;
  return jsonb_build_object('deleted', v_deleted, 'more', v_deleted = p_limit);
end; $$;

create or replace function public.organization_purge_preview(p_workspace_id uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with due as (
    select r.id, r.workspace_id, r.purge_after from public.rooms r
      where r.status = 'closed' and r.purge_after is not null and r.purge_after <= now()
        and exists (select 1 from public.workspaces w where w.id = r.workspace_id
          and (w.kind = 'personal' or (w.kind = 'organization' and r.schedule_repeat = 'none')))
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

create or replace function public.cleanup_job_health()
returns table(zoom_expiry_slot timestamptz, organization_purge_overdue boolean)
language sql stable security invoker set search_path = '' as $$
  select (select j.slot from public.job_runs j where j.job = 'zoom-expiry' order by j.slot desc limit 1),
    exists (
      select 1 from public.rooms r
        where r.status = 'closed' and r.purge_after is not null and r.purge_after < now() - interval '2 hours'
          and exists (select 1 from public.workspaces w where w.id = r.workspace_id
            and (w.kind = 'personal' or (w.kind = 'organization' and r.schedule_repeat = 'none')))
          and not exists (select 1 from public.demo_room_resets d where d.room_id = r.id)
    );
$$;

revoke all on function public.open_due_workspace_rooms(uuid,text,integer,boolean,integer),
  public.purge_expired_organization_rooms(integer, uuid), public.organization_purge_preview(uuid),
  public.cleanup_job_health() from public, anon, authenticated;
grant execute on function public.open_due_workspace_rooms(uuid,text,integer,boolean,integer),
  public.purge_expired_organization_rooms(integer, uuid), public.organization_purge_preview(uuid),
  public.cleanup_job_health() to service_role;

commit;
