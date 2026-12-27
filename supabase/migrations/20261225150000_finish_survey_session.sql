begin;
set local lock_timeout = '5s';
lock table public.rooms in share row exclusive mode;

create or replace function public.record_room_session() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_zone text;
  v_scheduled_for timestamptz;
  v_opening boolean;
begin
  if tg_op='INSERT' then
    if new.starts_at is not null then
      select name into v_zone from pg_catalog.pg_timezone_names where name=new.starts_tz;
      new.session_time_zone := coalesce(v_zone,new.session_time_zone);
      new.schedule_anchor := new.starts_at at time zone coalesce(v_zone,'UTC');
    end if;
    if new.status <> 'prepared' then
      new.current_session_id := public.start_room_session(
        new.id,null,coalesce(new.opened_at,new.created_at),null,new.closed_at);
    end if;
    return new;
  end if;

  select name into v_zone from pg_catalog.pg_timezone_names where name=coalesce(new.starts_tz,old.starts_tz);
  new.session_time_zone := coalesce(v_zone,old.session_time_zone);
  if new.starts_at is null then
    new.schedule_anchor := null;
  elsif new.current_session_id is not distinct from old.current_session_id and
    (new.starts_at is distinct from old.starts_at or new.starts_tz is distinct from old.starts_tz) then
    select name into v_zone from pg_catalog.pg_timezone_names where name=new.starts_tz;
    new.schedule_anchor := new.starts_at at time zone coalesce(v_zone,'UTC');
  end if;
  if (new.starts_at,new.starts_tz,new.schedule_repeat,new.schedule_auto_open)
      is distinct from (old.starts_at,old.starts_tz,old.schedule_repeat,old.schedule_auto_open) then
    new.schedule_open_blocked := false;
  end if;

  if old.status='open' and new.status='closed' then
    update public.room_sessions set ended_at=coalesce(new.closed_at,v_now)
      where id=old.current_session_id and ended_at is null;
  end if;

  -- Keep transfers an open provider room into its first organization session.
  -- An automatic opening already supplies a new session and advanced schedule.
  v_opening := new.status='open'
    and (old.status <> 'open' or new.workspace_id <> old.workspace_id);
  if v_opening and new.current_session_id is not distinct from old.current_session_id then
    -- A late manual opening serves the saved occurrence too. Advance it now
    -- so a subsequent visit cannot open that same occurrence again.
    if new.starts_at <= v_now + interval '24 hours' then
      v_scheduled_for := new.starts_at;
      -- Preserve the nominal wall time even if a future occurrence lands in a gap.
      select name into v_zone from pg_catalog.pg_timezone_names where name=new.starts_tz;
      new.schedule_anchor := coalesce(new.schedule_anchor, new.starts_at at time zone coalesce(v_zone,'UTC'));
      new.starts_at := public.next_room_occurrence(new.starts_at,new.starts_tz,new.schedule_anchor,new.schedule_repeat,v_now);
      if new.starts_at is null then
        new.starts_tz := null;
        new.schedule_anchor := null;
        new.schedule_repeat := 'none';
        new.schedule_auto_open := false;
        new.schedule_carry_over := false;
      end if;
      new.schedule_open_blocked := false;
    end if;
    if new.workspace_id <> old.workspace_id then new.opened_at := v_now; end if;
    new.current_session_id := public.start_room_session(
      new.id,old.current_session_id,coalesce(new.opened_at,v_now),v_scheduled_for,null);
  end if;

  if new.current_session_id is distinct from old.current_session_id then
    -- A provider room may stay open when Keep starts its organization
    -- session. End its previous surveys under the same room lock.
    update public.surveys set status='closed',closed_at=coalesce(new.opened_at,v_now)
      where room_id=new.id and session_id=old.current_session_id and status='live';
    new.ai_review_batch := null;
    new.ai_review_until := null;
    -- The opening already holds the room lock. Moving the same rows preserves
    -- their original ask times, votes, written comments and pins.
    if old.schedule_carry_over and old.current_session_id is not null then
      update public.questions set session_id=new.current_session_id,moderation_undo=null,
        ai_review_batch=null,ai_review_finished=false
        where room_id=new.id and session_id=old.current_session_id
          and status in ('approved','pending');
    end if;
  end if;
  return new;
end; $$;

-- A room kept by an earlier writer can already have an old live survey.
-- Preserve its launch session and use that session's recorded end.
update public.surveys s set status='closed',
  closed_at=greatest(s.launched_at,coalesce(previous.ended_at,latest.started_at))
from public.rooms r
join public.room_sessions latest on latest.room_id=r.id and latest.id=r.current_session_id
join public.room_sessions previous on previous.room_id=r.id and previous.id<>latest.id
where s.room_id=r.id and s.session_id=previous.id and s.status='live';

commit;
