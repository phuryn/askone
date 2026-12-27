begin;
set local lock_timeout = '5s';

create table public.room_sessions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade deferrable initially deferred,
  started_at timestamptz not null,
  ended_at timestamptz,
  scheduled_for timestamptz,
  unique (room_id, id)
);
alter table public.room_sessions enable row level security;
revoke all on table public.room_sessions from public, anon, authenticated;
grant select, insert, update, delete on table public.room_sessions to service_role;

alter table public.rooms
  add column current_session_id uuid,
  add column schedule_anchor timestamp,
  add column schedule_open_blocked boolean not null default false,
  add constraint rooms_current_session_fkey foreign key (id, current_session_id)
    references public.room_sessions(room_id, id);

alter table public.participants add column session_id uuid,
  add constraint participants_session_fkey foreign key (room_id, session_id)
    references public.room_sessions(room_id, id);
alter table public.questions add column session_id uuid,
  add constraint questions_session_fkey foreign key (room_id, session_id)
    references public.room_sessions(room_id, id);
alter table public.surveys add column session_id uuid,
  add constraint surveys_session_fkey foreign key (room_id, session_id)
    references public.room_sessions(room_id, id);
alter table public.close_emails add column session_id uuid,
  add constraint close_emails_session_fkey foreign key (room_id, session_id)
    references public.room_sessions(room_id, id);

-- Only the most recent opening timestamp survived before this migration.
insert into public.room_sessions (room_id, started_at, ended_at)
  select id, coalesce(opened_at, created_at), closed_at from public.rooms
  where status <> 'prepared' or opened_at is not null;
update public.rooms r set current_session_id=s.id from public.room_sessions s where s.room_id=r.id;
update public.participants p set session_id=r.current_session_id from public.rooms r where r.id=p.room_id;
update public.questions q set session_id=r.current_session_id from public.rooms r where r.id=q.room_id;
update public.surveys s set session_id=r.current_session_id from public.rooms r
  where r.id=s.room_id and s.launched_at is not null;
update public.close_emails e set session_id=r.current_session_id from public.rooms r where r.id=e.room_id;
-- The backfill queued surveys' existing deferred checks; run them now so the
-- constraint changes below can alter those tables (SQLSTATE 55006 otherwise).
set constraints all immediate;

alter table public.rooms add constraint rooms_open_has_session check (status <> 'open' or current_session_id is not null);
alter table public.questions alter column session_id set not null;
alter table public.surveys add constraint surveys_launched_has_session
  check ((launched_at is null) = (session_id is null));
create index participants_room_session_idx on public.participants (room_id, session_id);
create index questions_room_session_idx on public.questions (room_id, session_id);
create index surveys_room_session_idx on public.surveys (room_id, session_id);

create function public.next_room_occurrence(
  p_starts_at timestamptz, p_zone text, p_anchor timestamp, p_repeat text, p_now timestamptz
) returns timestamptz language plpgsql stable security invoker set search_path='' as $$
declare
  v_zone text;
  v_anchor timestamp;
  v_days integer;
  v_local_start date;
  v_local_now date;
  v_period integer;
  v_next timestamptz;
begin
  if p_repeat='none' then return null; end if;
  v_zone := coalesce((select name from pg_catalog.pg_timezone_names where name=p_zone), 'UTC');
  v_anchor := coalesce(p_anchor, p_starts_at at time zone v_zone);
  v_days := case when p_repeat='2weeks' then 14 else 7 end;
  v_local_start := (p_starts_at at time zone v_zone)::date;
  v_local_now := (p_now at time zone v_zone)::date;
  v_period := greatest((v_local_start - v_anchor::date) / v_days + 1,
                      (v_local_now - v_anchor::date) / v_days);
  v_next := (v_anchor + pg_catalog.make_interval(days => v_period * v_days)) at time zone v_zone;
  if v_next <= p_now then
    v_next := (v_anchor + pg_catalog.make_interval(days => (v_period + 1) * v_days)) at time zone v_zone;
  end if;
  return v_next;
end; $$;

-- The room writer holds the room lock. The deferred room FK also lets a room
-- INSERT create its first session before the room row itself is visible.
create function public.start_room_session(
  p_room_id uuid, p_previous uuid, p_started_at timestamptz, p_scheduled_for timestamptz, p_ended_at timestamptz
) returns uuid language plpgsql security invoker set search_path='' as $$
declare v_id uuid;
begin
  update public.room_sessions set ended_at=p_started_at
    where id=p_previous and room_id=p_room_id and ended_at is null;
  insert into public.room_sessions(room_id,started_at,scheduled_for,ended_at)
    values(p_room_id,p_started_at,p_scheduled_for,p_ended_at) returning id into v_id;
  return v_id;
end; $$;

create function public.record_room_session() returns trigger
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
      new.schedule_anchor := new.starts_at at time zone coalesce(v_zone,'UTC');
    end if;
    if new.status <> 'prepared' then
      new.current_session_id := public.start_room_session(
        new.id,null,coalesce(new.opened_at,new.created_at),null,new.closed_at);
    end if;
    return new;
  end if;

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
  if not v_opening or new.current_session_id is distinct from old.current_session_id then
    return new;
  end if;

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
  return new;
end; $$;

create trigger record_room_session before insert or update of status, workspace_id, starts_at, starts_tz,
  schedule_repeat, schedule_auto_open on public.rooms
  for each row execute function public.record_room_session();

-- Stamping at the write keeps the REST, MCP, member, provider and demo paths
-- aligned. Their normal writers already hold the room lock.
create function public.stamp_room_session() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if new.session_id is null then
    select current_session_id into new.session_id from public.rooms where id=new.room_id;
  end if;
  return new;
end; $$;

create trigger stamp_question_session before insert on public.questions
  for each row execute function public.stamp_room_session();
create trigger stamp_participant_session before insert on public.participants
  for each row execute function public.stamp_room_session();
create trigger stamp_survey_session before insert or update of launched_at on public.surveys
  for each row when (new.launched_at is not null) execute function public.stamp_room_session();
create trigger stamp_close_email_session before insert on public.close_emails
  for each row execute function public.stamp_room_session();

create or replace function public.join_room_with_offer(p_room_id uuid,p_token_hash text,p_variant text)
returns public.participants language plpgsql security invoker set search_path='' as $$
declare
  v_p public.participants;
  v_room public.rooms;
  v_workspace uuid;
  v_banned_until timestamptz;
begin
  select * into v_room from public.rooms where id=p_room_id;
  if not found then raise exception 'room_not_open' using errcode='P0002'; end if;
  v_workspace := v_room.workspace_id;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_workspace::text || ':' || p_token_hash, 0));
  select expires_at into v_banned_until from public.participant_bans
    where workspace_id=v_workspace and token_hash=p_token_hash and expires_at > now();
  if found then
    raise exception 'participant_banned:%', v_banned_until using errcode='P0004';
  end if;
  select * into v_p from public.participants where room_id=p_room_id and token_hash=p_token_hash;
  if v_p.id is not null and v_p.session_id = v_room.current_session_id then
    begin
      select * into v_room from public.rooms
        where id=p_room_id and workspace_id=v_workspace and status='open' for share;
      if not found then raise exception 'room_not_open' using errcode='P0002'; end if;
      if v_p.session_id is distinct from v_room.current_session_id then
        -- Release the shared lock before taking the exclusive admission lock.
        raise exception 'session_changed' using errcode='P0011';
      end if;
      update public.participants set last_seen_at=now() where id=v_p.id returning * into v_p;
      return v_p;
    exception when sqlstate 'P0011' then
      null;
    end;
  end if;
  select * into v_room from public.rooms
    where id=p_room_id and workspace_id=v_workspace and status='open' for update;
  if not found then raise exception 'room_not_open' using errcode='P0002'; end if;
  if (select count(*) from public.participants
      where room_id=p_room_id and session_id=v_room.current_session_id) >= v_room.participant_cap then
    raise exception 'room_full' using errcode='P0003';
  end if;
  if v_p.id is not null then
    update public.participants set session_id=v_room.current_session_id,last_seen_at=now()
      where id=v_p.id returning * into v_p;
  else
    insert into public.participants(room_id,token_hash,session_id)
      values(p_room_id,p_token_hash,v_room.current_session_id) returning * into v_p;
    if p_variant is not null and not v_room.branding_enabled then
      perform public.count_room_offer(p_variant, 'join', 'room');
    end if;
  end if;
  return v_p;
end; $$;

create or replace function public.lock_participant(p_room_id uuid, p_participant_id uuid)
returns public.participants language plpgsql security invoker set search_path='' as $$
declare v_p public.participants; v_workspace uuid; v_room public.rooms; v_banned_until timestamptz;
begin
  select * into v_p from public.participants where id=p_participant_id and room_id=p_room_id;
  select workspace_id into v_workspace from public.rooms where id=p_room_id;
  if v_p.id is null or v_workspace is null then
    raise exception 'question_not_in_room' using errcode='P0002';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_workspace::text || ':' || v_p.token_hash, 0));
  begin
    select * into v_room from public.rooms where id=p_room_id and workspace_id=v_workspace
      and status='open' for share;
    if not found then raise exception 'room_not_open' using errcode='P0002'; end if;
    select expires_at into v_banned_until from public.participant_bans
      where workspace_id=v_workspace and token_hash=v_p.token_hash and expires_at > now();
    if found then
      raise exception 'participant_banned:%', v_banned_until using errcode='P0004';
    end if;
    -- A rollover can happen between the join and the separate write RPC.
    select * into v_p from public.participants where id=p_participant_id and room_id=p_room_id;
    if not found then raise exception 'question_not_in_room' using errcode='P0002'; end if;
    if v_p.session_id is distinct from v_room.current_session_id then
      raise exception 'session_changed' using errcode='P0011';
    end if;
    return v_p;
  exception when sqlstate 'P0011' then
    return public.join_room_with_offer(p_room_id,v_p.token_hash,null);
  end;
end; $$;

create or replace view public.room_stats with (security_invoker = true) as
  select r.id as room_id,
    (select count(*) from public.participants p where p.room_id=r.id) as joined_total,
    (select count(*) from public.participants p where p.room_id=r.id and p.session_id=r.current_session_id
      and p.last_seen_at > now()-interval '5 minutes') as here_now,
    (select count(*) from public.questions q where q.room_id=r.id and q.status in ('approved','answered')) as question_count,
    (select count(*) from public.questions q where q.room_id=r.id and q.status='pending') as waiting_count,
    (select count(*) from public.questions q where q.room_id=r.id and q.status='answered') as answered_count,
    (select count(*) from public.participants p where p.room_id=r.id and p.session_id=r.current_session_id)
      as session_joined_total
  from public.rooms r;

create function public.open_due_room(
  p_workspace_id uuid, p_room_id uuid, p_expected_start timestamptz, p_demo_code text,
  p_open_limit integer, p_participant_cap integer, p_branding boolean, p_ai_allowance integer
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare
  v_room public.rooms;
  v_now timestamptz;
  v_next timestamptz;
  v_anchor timestamp;
  v_zone text;
  v_session uuid;
begin
  perform 1 from public.workspaces where id=p_workspace_id and kind='organization' for update;
  if not found then return null; end if;
  select * into v_room from public.rooms where id=p_room_id and workspace_id=p_workspace_id
    and code is distinct from p_demo_code
    and not exists (select 1 from public.demo_room_resets d where d.room_id=p_room_id)
    for update;
  if not found then return null; end if;
  v_now := clock_timestamp();
  if not v_room.schedule_auto_open or v_room.starts_at is null or v_room.starts_at > v_now
    or v_room.starts_at is distinct from p_expected_start
    or (v_room.status='closed' and v_room.purge_after <= v_now) then return v_room; end if;
  if p_open_limit is null or p_open_limit < 1 or p_participant_cap is null or p_participant_cap < 1
    or p_ai_allowance is null or p_ai_allowance < 1 then raise exception 'invalid_limit'; end if;
  if v_room.status <> 'open'
    and (select count(*) from public.rooms where workspace_id=p_workspace_id and status='open') >= p_open_limit then
    if not v_room.schedule_open_blocked then
      update public.rooms set schedule_open_blocked=true where id=p_room_id returning * into v_room;
    end if;
    return v_room;
  end if;

  select name into v_zone from pg_catalog.pg_timezone_names where name=v_room.starts_tz;
  v_anchor := coalesce(v_room.schedule_anchor,v_room.starts_at at time zone coalesce(v_zone,'UTC'));
  v_next := public.next_room_occurrence(v_room.starts_at,v_room.starts_tz,v_anchor,v_room.schedule_repeat,v_now);
  v_session := public.start_room_session(v_room.id,v_room.current_session_id,v_now,v_room.starts_at,null);
  if v_room.status='open' then
    update public.surveys set status='closed',closed_at=v_now where room_id=p_room_id and status='live';
  end if;
  update public.rooms set status='open',opened_at=v_now,closed_at=null,purge_after=null,
    participant_cap=p_participant_cap,branding_enabled=coalesce(p_branding,false),
    ai_question_allowance=case when v_room.status='prepared' and v_room.moderation='ai'
      then p_ai_allowance else v_room.ai_question_allowance end,
    current_session_id=v_session,starts_at=v_next,schedule_open_blocked=false,
    starts_tz=case when v_next is not null then v_room.starts_tz end,
    schedule_anchor=case when v_next is not null then v_anchor end,
    schedule_repeat=case when v_next is not null then v_room.schedule_repeat else 'none' end,
    schedule_auto_open=v_next is not null,
    schedule_carry_over=v_next is not null and v_room.schedule_carry_over
    where id=p_room_id returning * into v_room;
  return v_room;
end; $$;

create function public.close_and_open_room(
  p_workspace_id uuid, p_room_id uuid, p_close_id uuid, p_expected_status text,
  p_expected_session uuid, p_expected_close_session uuid, p_expected_start timestamptz, p_demo_code text,
  p_open_limit integer, p_participant_cap integer, p_branding boolean, p_ai_allowance integer
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_close public.rooms; v_count integer;
begin
  perform 1 from public.workspaces where id=p_workspace_id and kind='organization' for update;
  if not found or p_room_id=p_close_id then raise exception 'room_not_found' using errcode='PT404'; end if;
  perform id from public.rooms where workspace_id=p_workspace_id and id in (p_room_id,p_close_id) order by id for update;
  select * into v_room from public.rooms where workspace_id=p_workspace_id and id=p_room_id;
  select * into v_close from public.rooms where workspace_id=p_workspace_id and id=p_close_id;
  if v_room.id is null or v_close.id is null
    or p_demo_code in (v_room.code,v_close.code)
    or exists (select 1 from public.demo_room_resets where room_id in (p_room_id,p_close_id)) then
    raise exception 'room_not_found' using errcode='PT404';
  end if;
  if v_room.status not in ('prepared','closed') or v_room.status is distinct from p_expected_status
    or v_room.current_session_id is distinct from p_expected_session or v_close.status <> 'open'
    or v_close.current_session_id is distinct from p_expected_close_session
    or (p_expected_start is not null and (not v_room.schedule_auto_open or not v_room.schedule_open_blocked
      or v_room.starts_at is distinct from p_expected_start or v_room.starts_at > clock_timestamp()
      or v_room.purge_after <= clock_timestamp())) then
    raise exception 'room_open_conflict' using errcode='PT409';
  end if;
  if p_open_limit is null or p_open_limit < 1 or p_participant_cap is null or p_participant_cap < 1 then
    raise exception 'invalid_limit';
  end if;
  select count(*) into v_count from public.rooms where workspace_id=p_workspace_id and status='open';
  if v_count > p_open_limit then raise exception 'room_limit_reached' using errcode='P0005'; end if;

  perform public.close_room(p_close_id,null);
  if p_expected_start is not null then
    v_room := public.open_due_room(p_workspace_id,p_room_id,p_expected_start,p_demo_code,
      p_open_limit,p_participant_cap,p_branding,p_ai_allowance);
    if v_room.status is distinct from 'open' then raise exception 'room_open_conflict' using errcode='PT409'; end if;
    return v_room;
  end if;
  if v_room.status='prepared' then
    return public.open_prepared_room(p_room_id,p_participant_cap,p_open_limit,p_branding);
  end if;
  return public.reopen_room(p_room_id,p_open_limit,p_branding,p_participant_cap);
end; $$;

revoke all on function public.next_room_occurrence(timestamptz,text,timestamp,text,timestamptz) from public, anon, authenticated;
revoke all on function public.start_room_session(uuid,uuid,timestamptz,timestamptz,timestamptz) from public, anon, authenticated;
revoke all on function public.record_room_session() from public, anon, authenticated;
revoke all on function public.stamp_room_session() from public, anon, authenticated;
revoke all on function public.join_room_with_offer(uuid,text,text) from public, anon, authenticated;
revoke all on function public.lock_participant(uuid,uuid) from public, anon, authenticated;
revoke all on function public.open_due_room(uuid,uuid,timestamptz,text,integer,integer,boolean,integer) from public, anon, authenticated;
revoke all on function public.close_and_open_room(uuid,uuid,uuid,text,uuid,uuid,timestamptz,text,integer,integer,boolean,integer) from public, anon, authenticated;
grant execute on function public.next_room_occurrence(timestamptz,text,timestamp,text,timestamptz) to service_role;
grant execute on function public.start_room_session(uuid,uuid,timestamptz,timestamptz,timestamptz) to service_role;
grant execute on function public.record_room_session() to service_role;
grant execute on function public.stamp_room_session() to service_role;
grant execute on function public.join_room_with_offer(uuid,text,text) to service_role;
grant execute on function public.lock_participant(uuid,uuid) to service_role;
grant execute on function public.open_due_room(uuid,uuid,timestamptz,text,integer,integer,boolean,integer) to service_role;
grant execute on function public.close_and_open_room(uuid,uuid,uuid,text,uuid,uuid,timestamptz,text,integer,integer,boolean,integer) to service_role;

commit;
