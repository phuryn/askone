begin;
set local lock_timeout = '5s';
lock table public.rooms in share row exclusive mode;

-- The active set also supplies Keep's preview and the names in a refusal.
-- schedule_auto_open implies starts_at is set (rooms_schedule_options_check).
create or replace function public.active_rooms(p_workspace_id uuid)
returns table(code text, name text, is_open boolean, opens_at timestamptz, zone text)
language sql stable security invoker set search_path='' as $$
  select r.code,r.name,r.status='open',case when r.schedule_auto_open then r.starts_at end,r.starts_tz
    from public.rooms r where r.workspace_id=p_workspace_id and (r.status='open' or r.schedule_auto_open);
$$;

-- Call only on inactive -> active, after locking the workspace, before writing.
-- A downgrade preserves every existing reservation. The refusal describes
-- exactly the rooms counted, even if a slot frees up before the response.
create or replace function public.require_room_slot(p_workspace_id uuid,p_limit integer)
returns void language plpgsql security invoker set search_path='' as $$
declare v_rooms json;
begin
  if p_limit is null or p_limit < 1 then raise exception 'invalid_limit'; end if;
  select json_agg(a order by a.name,a.code) into v_rooms from public.active_rooms(p_workspace_id) a
    having count(*) >= p_limit;
  if found then
    raise exception 'room_limit_reached' using errcode='P0005', detail=v_rooms::text;
  end if;
end; $$;

-- Within one closure, a host can extend a deadline but never shorten it.
-- Only the stored occurrence matters, even for an abandoned weekly room.
create or replace function public.organization_room_deadline(
  p_closed_at timestamptz,p_starts_at timestamptz,p_auto_open boolean,p_previous timestamptz
) returns timestamptz language sql stable security invoker set search_path='' as $$
  select greatest(p_previous,
    greatest(p_closed_at,case when p_auto_open then p_starts_at end) + interval '30 days');
$$;

update public.rooms r
  set purge_after=public.organization_room_deadline(r.closed_at,r.starts_at,r.schedule_auto_open,r.purge_after)
  where r.status='closed' and r.schedule_auto_open
    and exists (select 1 from public.workspaces w where w.id=r.workspace_id and w.kind='organization');

-- Retire the unreleased swap and the two due-opening signatures with a quota.
-- The old flag stays in the schema, unused.
drop function if exists public.close_and_open_member_room(uuid,uuid,uuid,text,uuid,uuid,timestamptz,text,integer,integer,boolean,integer,text);
drop function if exists public.close_and_open_room(uuid,uuid,uuid,text,uuid,uuid,timestamptz,text,integer,integer,boolean,integer);
drop function if exists public.open_due_workspace_rooms(uuid,text,integer,integer,boolean,integer);
drop function if exists public.open_due_room(uuid,uuid,timestamptz,text,integer,integer,boolean,integer);
drop function if exists public.save_room_schedule(uuid,uuid,text,jsonb,timestamptz,text,text,boolean,boolean);
drop function if exists public.set_room_schedule(uuid,uuid,text,timestamptz,text,text,boolean,boolean);
drop function if exists public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean,boolean);

create or replace function public.open_room(
  p_workspace_id uuid,p_code text,p_name text,p_participant_cap integer,
  p_open_limit integer,p_moderated boolean,p_request_id uuid default null,
  p_branding boolean default false,p_moderation text default null,
  p_ai_allowance integer default null,p_answers_by_email boolean default null
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_moderation text; v_saved boolean;
begin
  v_moderation := coalesce(p_moderation,case when p_moderated then 'manual' else 'none' end);
  if v_moderation not in ('none','manual','ai')
    or p_moderated is distinct from (v_moderation <> 'none') then raise exception 'invalid_moderation'; end if;
  if v_moderation='ai' and (p_ai_allowance is null or p_ai_allowance < 1) then raise exception 'invalid_limit'; end if;
  select last_answers_by_email into v_saved from public.workspaces
    where id=p_workspace_id and (kind='organization' or p_answers_by_email is null) for update;
  if not found then raise exception 'workspace_not_found' using errcode='PT404'; end if;
  if p_request_id is not null then
    select * into v_room from public.rooms where workspace_id=p_workspace_id and request_id=p_request_id for update;
    if found then
      if v_room.name <> p_name or v_room.moderation <> v_moderation then raise exception 'request_conflict'; end if;
      return v_room;
    end if;
  end if;
  perform public.require_room_slot(p_workspace_id,p_open_limit);
  insert into public.rooms(workspace_id,code,name,participant_cap,moderated,moderation,
    ai_question_allowance,request_id,branding_enabled,answers_by_email)
  values(p_workspace_id,p_code,p_name,p_participant_cap,v_moderation<>'none',v_moderation,
    case when v_moderation='ai' then p_ai_allowance else null end,p_request_id,coalesce(p_branding,false),coalesce(p_answers_by_email,false))
  returning * into v_room;
  if p_answers_by_email is not null and p_answers_by_email is distinct from v_saved then
    update public.workspaces set last_answers_by_email=p_answers_by_email where id=p_workspace_id;
  end if;
  return v_room;
end; $$;

create or replace function public.prepare_room(
  p_workspace_id uuid,p_code text,p_name text,p_moderated boolean,
  p_starts_at timestamptz default null,p_request_id uuid default null,
  p_prepared_limit integer default null,p_starts_tz text default null,
  p_moderation text default null,p_ai_allowance integer default null,
  p_branding boolean default false,p_answers_by_email boolean default null,
  p_active_limit integer default null
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare
  v_room public.rooms;
  v_count integer;
  v_moderation text;
  v_saved boolean;
  v_kind text;
  v_start jsonb := jsonb_build_array(extract(epoch from p_starts_at),p_starts_tz);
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
        or coalesce(v_room.prepare_creation_start,
          jsonb_build_array(extract(epoch from v_room.starts_at),v_room.starts_tz)) is distinct from v_start
      then raise exception 'request_conflict'; end if;
      return v_room;
    end if;
  end if;
  if p_prepared_limit is null or p_prepared_limit < 1 then raise exception 'invalid_limit'; end if;
  if p_starts_tz is not null and pg_catalog.char_length(p_starts_tz) not between 1 and 64 then raise exception 'invalid_starts_tz'; end if;
  select count(*) into v_count from public.rooms where workspace_id=p_workspace_id and status='prepared';
  if v_count >= p_prepared_limit then raise exception 'prepared_room_limit_reached' using errcode='P0005'; end if;
  if v_kind='organization' and p_starts_at is not null then
    perform public.require_room_slot(p_workspace_id,p_active_limit);
  end if;
  insert into public.rooms(workspace_id,code,name,moderated,moderation,ai_question_allowance,
    status,opened_at,starts_at,starts_tz,request_id,branding_enabled,answers_by_email,schedule_auto_open,prepare_creation_start)
  values(p_workspace_id,p_code,p_name,v_moderation<>'none',v_moderation,
    case when v_moderation='ai' then p_ai_allowance else null end,
    'prepared',null,p_starts_at,p_starts_tz,p_request_id,coalesce(p_branding,false),coalesce(p_answers_by_email,false),
    v_kind='organization' and p_starts_at is not null,case when p_request_id is not null then v_start end)
    returning * into v_room;
  if p_answers_by_email is not null and p_answers_by_email is distinct from v_saved then
    update public.workspaces set last_answers_by_email=p_answers_by_email where id=p_workspace_id;
  end if;
  return v_room;
end; $$;

create or replace function public.open_prepared_room(
  p_room_id uuid, p_participant_cap integer, p_open_limit integer, p_branding boolean default false
) returns public.rooms language plpgsql security invoker set search_path = '' as $$
declare v_room public.rooms; v_workspace uuid;
begin
  select workspace_id into v_workspace from public.rooms where id=p_room_id;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  -- Same lock as open_room/reopen_room, before locking the room itself.
  perform 1 from public.workspaces where id=v_workspace for update;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  select * into v_room from public.rooms where id=p_room_id and workspace_id=v_workspace for update;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  if v_room.status='open' then return v_room; end if;
  if v_room.status <> 'prepared' then raise exception 'room_not_prepared' using errcode='P0002'; end if;
  if p_participant_cap is null or p_participant_cap < 1 then raise exception 'invalid_limit'; end if;
  if not v_room.schedule_auto_open then
    perform public.require_room_slot(v_workspace,p_open_limit);
  end if;
  update public.rooms set status='open',opened_at=now(),participant_cap=p_participant_cap,branding_enabled=coalesce(p_branding,false)
    where id=p_room_id returning * into v_room;
  return v_room;
end; $$;

create or replace function public.reopen_room(p_room_id uuid,p_open_limit integer,
  p_branding boolean default false,p_participant_cap integer default null)
returns public.rooms language plpgsql security invoker set search_path='' as $$
declare r public.rooms; w uuid;
begin
  select workspace_id into w from public.rooms where id=p_room_id;
  if not found then raise exception 'room_not_closed' using errcode='P0002'; end if;
  perform 1 from public.workspaces where id=w for update;
  select * into r from public.rooms where id=p_room_id and workspace_id=w for update;
  if not found or r.status <> 'closed' then raise exception 'room_not_closed' using errcode='P0002'; end if;
  if p_participant_cap is null or p_participant_cap < 1 then raise exception 'invalid_limit'; end if;
  if not r.schedule_auto_open then
    perform public.require_room_slot(w,p_open_limit);
  end if;
  update public.rooms set status='open',opened_at=now(),closed_at=null,purge_after=null,
    branding_enabled=coalesce(p_branding,false),participant_cap=p_participant_cap
    where id=p_room_id returning * into r;
  return r;
end; $$;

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
  return v_room;
end; $$;

create or replace function public.save_room_schedule(
  p_workspace_id uuid,p_room_id uuid,p_demo_code text,p_expected jsonb,
  p_starts_at timestamptz default null,p_starts_tz text default null,
  p_repeat text default null,p_auto_open boolean default null,p_carry_over boolean default null,
  p_active_limit integer default null
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms;
begin
  perform 1 from public.workspaces where id=p_workspace_id and kind='organization' for update;
  select r.* into v_room from public.rooms r join public.workspaces w on w.id=r.workspace_id
    where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization'
      and r.code is distinct from p_demo_code
      and not exists (select 1 from public.demo_room_resets d where d.room_id=r.id)
    for update of r;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  if p_expected is distinct from jsonb_build_object(
    'startsAt',v_room.starts_at,'startsTz',v_room.starts_tz,'repeat',v_room.schedule_repeat,
    'autoOpen',v_room.schedule_auto_open,'carryOver',v_room.schedule_carry_over
  ) then raise exception 'schedule_changed' using errcode='PT409'; end if;
  return public.set_room_schedule(p_workspace_id,p_room_id,p_demo_code,p_starts_at,p_starts_tz,
    p_repeat,p_auto_open,p_carry_over,p_active_limit);
end; $$;

create or replace function public.close_room(p_room_id uuid,p_recipient_hash text)
returns public.close_emails language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_mail public.close_emails; v_now timestamptz;
begin
  select * into v_room from public.rooms where id=p_room_id for update;
  if not found then raise exception 'room_not_found'; end if;
  if v_room.status='prepared' then raise exception 'room_not_open' using errcode='P0002'; end if;
  if v_room.status='open' then
    v_now := clock_timestamp();
    update public.rooms set status='closed',closed_at=v_now,purge_after=public.organization_room_deadline(v_now,starts_at,schedule_auto_open,null)
      where id=p_room_id returning * into v_room;
    update public.surveys set status='closed',closed_at=v_now where room_id=p_room_id and session_id=v_room.current_session_id and status='live';
    if p_recipient_hash is null then
      delete from public.close_emails where room_id=p_room_id;
    end if;
  end if;
  if p_recipient_hash is null then return null; end if;
  select * into v_mail from public.close_emails where room_id=p_room_id and closed_at=v_room.closed_at
    and session_id is not distinct from v_room.current_session_id;
  if found then return v_mail; end if;
  insert into public.close_emails(room_id,closed_at,recipient_hash,room_name,session_id,questions)
    select v_room.id,v_room.closed_at,p_recipient_hash,v_room.name,v_room.current_session_id,
      coalesce((select jsonb_agg(jsonb_build_object(
        'question_id',q.id,'session_id',q.session_id,'body',q.body,'answer_body',q.answer_body,'answered_at',q.answered_at,
        'display_name',p.display_name,'status',q.status,'vote_count',q.vote_count,
        'pinned',q.pinned,'created_at',q.created_at) order by q.created_at,q.id)
        from public.questions q left join public.participants p on p.id=q.participant_id
        where q.room_id=p_room_id and q.session_id=v_room.current_session_id and q.status in ('pending','approved','answered')),'[]'::jsonb)
    returning * into v_mail;
  return v_mail;
end; $$;

create or replace function public.keep_zoom_rooms(p_ticket_hash text,p_workspace_id uuid,p_open_limit integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_ticket public.zoom_keep_tickets; v_source uuid; v_now timestamptz; v_room public.rooms;
  v_moved integer; v_closed_code text := null;
begin
  if p_open_limit is null or p_open_limit < 1 then raise exception 'invalid_limit'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('askone:zoom:lifecycle',0));
  v_now := clock_timestamp();
  select * into v_ticket from public.zoom_keep_tickets where token_hash=p_ticket_hash and expires_at > v_now;
  if not found then raise exception 'invalid_keep_ticket' using errcode='PT404'; end if;
  v_source := v_ticket.workspace_id;
  -- Member authorization precedes this RPC in zoom-keep.ts. SQL independently
  -- refuses a Zoom/personal/missing target and locks its allowance with normal
  -- member room openings. Never accept a Zoom cookie on the member surface.
  perform id from public.workspaces where id in (v_source,p_workspace_id) order by id for update;
  if not exists(select 1 from public.workspaces where id=p_workspace_id and kind='organization')
    or not exists(select 1 from public.workspaces where id=v_source and kind='zoom') then
    raise exception 'workspace_not_found' using errcode='PT404'; end if;
  perform public.expire_zoom_rooms(v_source);
  select * into v_ticket from public.zoom_keep_tickets where token_hash=p_ticket_hash and expires_at > clock_timestamp() for update;
  if not found then raise exception 'invalid_keep_ticket' using errcode='PT404'; end if;
  perform id from public.rooms where workspace_id=v_source order by id for update;
  select * into v_room from public.rooms where workspace_id=v_source and status='open';
  if found and (select count(*) from public.active_rooms(p_workspace_id)) >= p_open_limit then
    -- Keep all content; close the incoming room, leaving the organization's
    -- existing sessions alone. Stage 2 must disclose this before confirmation.
    update public.rooms set status='closed',closed_at=v_now,purge_after=v_now+interval '7 days' where id=v_room.id;
    update public.surveys set status='closed',closed_at=v_now where room_id=v_room.id and status='live';
    v_closed_code := v_room.code;
  end if;
  -- Creation request IDs are anonymous intents, not member creation retries.
  -- Clearing them also avoids a target-workspace request-key collision.
  update public.rooms set workspace_id=p_workspace_id,request_id=null,
    purge_after=case when status='closed' then public.organization_room_deadline(closed_at,null,false,null) else null end
    where workspace_id=v_source;
  get diagnostics v_moved = row_count;
  -- Move today's reservations as well: keeping must not reset fair use or
  -- discard already-spent classifications. Question reservation markers stay.
  insert into public.ai_moderation_usage(workspace_id,day,count)
    select p_workspace_id,day,count from public.ai_moderation_usage where workspace_id=v_source
    on conflict(workspace_id,day) do update set count=public.ai_moderation_usage.count+excluded.count;
  delete from public.workspaces where id=v_source;
  return jsonb_build_object('moved',v_moved,'closedCode',v_closed_code);
end; $$;

create or replace function public.open_due_room(
  p_workspace_id uuid, p_room_id uuid, p_expected_start timestamptz, p_demo_code text,
  p_participant_cap integer, p_branding boolean, p_ai_allowance integer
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
  if p_participant_cap is null or p_participant_cap < 1
    or p_ai_allowance is null or p_ai_allowance < 1 then raise exception 'invalid_limit'; end if;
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
    current_session_id=v_session,starts_at=v_next,
    starts_tz=case when v_next is not null then v_room.starts_tz end,
    schedule_anchor=case when v_next is not null then v_anchor end,
    schedule_repeat=case when v_next is not null then v_room.schedule_repeat else 'none' end,
    schedule_auto_open=v_next is not null,
    schedule_carry_over=v_next is not null and v_room.schedule_carry_over
    where id=p_room_id returning * into v_room;
  return v_room;
end; $$;

create or replace function public.open_due_workspace_rooms(
  p_workspace_id uuid,p_demo_code text,p_participant_cap integer,
  p_branding boolean,p_ai_allowance integer
) returns void language plpgsql security invoker set search_path='' as $$
declare v_room record; v_now timestamptz := clock_timestamp();
begin
  for v_room in
    select id,starts_at from public.rooms where workspace_id=p_workspace_id
      and schedule_auto_open and starts_at<=v_now and code is distinct from p_demo_code
      and (status<>'closed' or purge_after>v_now)
      and not exists (select 1 from public.demo_room_resets d where d.room_id=rooms.id)
    order by starts_at,id
  loop
    perform public.open_due_room(p_workspace_id,v_room.id,v_room.starts_at,p_demo_code,
      p_participant_cap,p_branding,p_ai_allowance);
  end loop;
end; $$;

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

create or replace function public.public_room_snapshot(
  p_code text,p_token_hash text default null,p_sort text default 'top',p_after jsonb default null,
  p_limit integer default 50,p_view text default null
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare r public.rooms; p public.participants; s record; banned boolean; banned_until timestamptz; name_blocked_until timestamptz; waiting integer;
  v_survey public.surveys; v_survey_json jsonb := null; v_mine jsonb; v_snapshot jsonb;
  v_live public.surveys; v_live_json jsonb; v_live_mine jsonb; v_surveys_json jsonb := '[]'::jsonb;
  v_any_live boolean; v_batch timestamptz;
begin
  if p_view is not null and p_view not in ('active','answered','screen') then
    raise exception 'invalid_question_view';
  end if;
  select * into r from public.rooms where code=upper(p_code);
  if not found then return null; end if;
  if r.status='prepared' then
    v_snapshot := jsonb_build_object(
      'room',jsonb_build_object('code',r.code,'name',r.name,'status',r.status,'cap',r.participant_cap,
      'branded',r.branding_enabled,
      'brand',case when r.branding_enabled then (select jsonb_build_object('scheme',b.scheme,'color',b.color)
        from public.workspace_brand b where b.workspace_id=r.workspace_id and b.scheme<>'askone') else null end,
      'logoKey',case when r.branding_enabled then (select key from public.workspace_logos where workspace_id=r.workspace_id) else null end,
        'moderated',r.moderated,'opened_at',r.opened_at,'closed_at',r.closed_at,
        'starts_at',r.starts_at,'starts_tz',r.starts_tz,
      'next_auto_open_at',case when r.schedule_auto_open
        and (r.purge_after is null or r.purge_after > statement_timestamp()) then r.starts_at end,'here',0,'questionCount',0),
      'questions','[]'::jsonb,'visitorName',null,'banned',false,'bannedUntil',null,'nameBlockedUntil',null,
      'waitingOnModeration',0,'survey',null,'surveys','[]'::jsonb);
    if p_view is null then return v_snapshot; end if;
    return v_snapshot || jsonb_build_object('answeredCount',0);
  end if;
  select * into p from public.participants where room_id=r.id and token_hash=p_token_hash;
  select expires_at into banned_until from public.participant_bans
    where workspace_id=r.workspace_id and token_hash=p_token_hash
      and expires_at > now();
  banned := found;
  select public.participant_name_block_expiry(r.workspace_id,p_token_hash) into name_blocked_until;
  select here_now,session_question_count,session_answered_count into s from public.room_stats where room_id=r.id;
  select count(*) into waiting from public.questions where room_id=r.id and session_id=r.current_session_id and participant_id=p.id and status='pending';
  if not banned then
    -- Keep the deployed singular contract byte-for-byte in meaning: one live
    -- survey selected by id descending, otherwise the most recently closed.
    select * into v_survey from public.surveys where room_id=r.id and session_id=r.current_session_id and status in ('live','closed')
      order by (status='live') desc,closed_at desc nulls last,id desc limit 1;
    if found and (v_survey.status='live' or v_survey.results_public) then
      select coalesce(jsonb_agg(a.option_id order by a.option_id),'[]'::jsonb) into v_mine
        from public.survey_answers a where a.survey_id=v_survey.id and a.participant_id=p.id;
      v_survey_json := jsonb_build_object('id',v_survey.id,'question',v_survey.question,'mode',v_survey.mode,'kind',v_survey.kind,
        'status',v_survey.status,'resultsPublic',v_survey.results_public,'mine',v_mine);
      if v_survey.kind='rating' then
        v_survey_json := v_survey_json || jsonb_build_object('ratingMinLabel',v_survey.rating_min_label,'ratingMaxLabel',v_survey.rating_max_label);
      end if;
      if v_survey.status='closed' and v_survey.correct_option_id is not null then
        v_survey_json := v_survey_json || jsonb_build_object('correctOptionId',v_survey.correct_option_id);
      end if;
      if v_survey.kind='word_cloud' then
        v_survey_json := v_survey_json || jsonb_build_object('answered',exists(select 1 from public.survey_text_answers a
          where a.survey_id=v_survey.id and a.participant_id=p.id));
        if v_survey.results_public then
          v_survey_json := v_survey_json || public.survey_results(v_survey.id,r.id);
        end if;
      elsif v_survey.results_public and (v_survey.status='closed' or jsonb_array_length(v_mine)>0) then
        v_survey_json := v_survey_json || public.survey_results(v_survey.id,r.id);
      else
        v_survey_json := v_survey_json || jsonb_build_object('options',(
          select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'label',o.label,'position',o.position)
            || case when v_survey.kind='rating' then jsonb_build_object('score',o.score) else '{}'::jsonb end
            order by o.position,o.id),'[]'::jsonb) from public.survey_options o where o.survey_id=v_survey.id));
      end if;
    end if;

    -- Cards use immutable launch order. Answering changes neither key, so
    -- polling cannot move a card under a participant's thumb. A later launch
    -- appends after cards already on screen; id is the deterministic tie-break.
    select exists(select 1 from public.surveys where room_id=r.id and session_id=r.current_session_id and status='live') into v_any_live;
    if not v_any_live then
      select max(closed_at) into v_batch from public.surveys where room_id=r.id and session_id=r.current_session_id and status='closed';
    end if;
    for v_live in
      select * from public.surveys where room_id=r.id and session_id=r.current_session_id
        and ((v_any_live and status='live')
          or (not v_any_live and status='closed' and closed_at=v_batch))
      order by launched_at,id
    loop
      if not (v_live.status='live' or v_live.results_public) then continue; end if;
      select coalesce(jsonb_agg(a.option_id order by a.option_id),'[]'::jsonb) into v_live_mine
        from public.survey_answers a where a.survey_id=v_live.id and a.participant_id=p.id;
      v_live_json := jsonb_build_object('id',v_live.id,'question',v_live.question,'mode',v_live.mode,'kind',v_live.kind,
        'status',v_live.status,'resultsPublic',v_live.results_public,'mine',v_live_mine);
      if v_live.kind='rating' then
        v_live_json := v_live_json || jsonb_build_object('ratingMinLabel',v_live.rating_min_label,'ratingMaxLabel',v_live.rating_max_label);
      end if;
      if v_live.status='closed' and v_live.correct_option_id is not null then
        v_live_json := v_live_json || jsonb_build_object('correctOptionId',v_live.correct_option_id);
      end if;
      if v_live.kind='word_cloud' then
        v_live_json := v_live_json || jsonb_build_object('answered',exists(select 1 from public.survey_text_answers a
          where a.survey_id=v_live.id and a.participant_id=p.id));
        if v_live.results_public then
          v_live_json := v_live_json || public.survey_results(v_live.id,r.id);
        end if;
      elsif v_live.results_public and (v_live.status='closed' or jsonb_array_length(v_live_mine)>0) then
        v_live_json := v_live_json || public.survey_results(v_live.id,r.id);
      else
        v_live_json := v_live_json || jsonb_build_object('options',(
          select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'label',o.label,'position',o.position)
            || case when v_live.kind='rating' then jsonb_build_object('score',o.score) else '{}'::jsonb end
            order by o.position,o.id),'[]'::jsonb) from public.survey_options o where o.survey_id=v_live.id));
      end if;
      v_surveys_json := v_surveys_json || jsonb_build_array(v_live_json);
    end loop;
  end if;
  v_snapshot := jsonb_build_object(
    'room',jsonb_build_object('code',r.code,'name',r.name,'status',r.status,'cap',r.participant_cap,
      'branded',r.branding_enabled,
      'brand',case when r.branding_enabled then (select jsonb_build_object('scheme',b.scheme,'color',b.color)
        from public.workspace_brand b where b.workspace_id=r.workspace_id and b.scheme<>'askone') else null end,
      'logoKey',case when r.branding_enabled then (select key from public.workspace_logos where workspace_id=r.workspace_id) else null end,
      'moderated',r.moderated,'opened_at',r.opened_at,'closed_at',r.closed_at,'starts_at',r.starts_at,'starts_tz',r.starts_tz,
      'next_auto_open_at',case when r.schedule_auto_open
        and (r.purge_after is null or r.purge_after > statement_timestamp()) then r.starts_at end,
      'here',case when banned then 0 else coalesce(s.here_now,0) end,
      'questionCount',case when banned then 0 else coalesce(s.session_question_count,0) end),
    'questions',case when banned then '[]'::jsonb else public.question_feed(r.id,p.id,false,p_sort,p_after,p_limit,coalesce(p_view,'screen')) end,
    'visitorName',p.display_name,'banned',banned,'bannedUntil',banned_until,'nameBlockedUntil',name_blocked_until,
    'waitingOnModeration',case when banned then 0 else waiting end,
    'survey',v_survey_json,'surveys',v_surveys_json,'sessionId',r.current_session_id,
    'upNextId',case when not banned and r.status='open' then (
      select q.id from public.questions q where q.room_id=r.id and q.session_id=r.current_session_id
        and q.status='approved' and q.pinned order by q.vote_count desc,q.created_at,q.id limit 1
    ) end);
  if p_view is null then return v_snapshot; end if;
  return v_snapshot || jsonb_build_object(
    'answeredCount',case when banned then 0 else coalesce(s.session_answered_count,0) end
  );
end; $$;

create or replace function public.shared_room_feed(p_code text)
returns jsonb language sql stable security invoker set search_path='' as $$
  with room as (
    select * from public.rooms where code = upper(p_code)
  ), visible_surveys as (
    select s.*, max(s.closed_at) over () as latest_close,
      bool_or(s.status = 'live') over () as any_live
    from public.surveys s join room r on r.id = s.room_id
    where r.status <> 'prepared' and s.session_id=r.current_session_id and s.status in ('live', 'closed')
  )
  select jsonb_build_object(
    'readAt', extract(epoch from statement_timestamp()) * 1000,
    'room', jsonb_build_object(
      'code', r.code, 'name', r.name, 'status', r.status, 'cap', r.participant_cap,
      'moderated', r.moderated, 'opened_at', r.opened_at, 'closed_at', r.closed_at,
      'starts_at', r.starts_at, 'starts_tz', r.starts_tz,
      'next_auto_open_at',case when r.schedule_auto_open
        and (r.purge_after is null or r.purge_after > statement_timestamp()) then r.starts_at end,
      'here', coalesce(stats.here_now, 0), 'questionCount', coalesce(stats.session_question_count, 0),
      'branded', r.branding_enabled,
      'brand', case when r.branding_enabled then (
        select jsonb_build_object('scheme', b.scheme, 'color', b.color)
        from public.workspace_brand b where b.workspace_id = r.workspace_id and b.scheme <> 'askone'
      ) end,
      'logoKey', case when r.branding_enabled then (
        select l.key from public.workspace_logos l where l.workspace_id = r.workspace_id
      ) end
    ),
    'answeredCount', coalesce(stats.session_answered_count, 0),
    'feeds', case when r.status = 'prepared' then '{}'::jsonb else (
      select jsonb_object_agg(f.view || ':' || f.sort, (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', q.item->'id', 'body', q.item->'body', 'answer_body', q.item->'answer_body',
          'answered_at', q.item->'answered_at', 'marked_answered_at', q.item->'marked_answered_at',
          'status', q.item->'status', 'pinned', q.item->'pinned',
          'vote_count', q.item->'vote_count', 'created_at', q.item->'created_at',
          'display_name', q.item->'display_name', 'cursor', q.item->'cursor'
        ) order by q.position), '[]'::jsonb)
        from jsonb_array_elements(public.question_feed(r.id, null, false, f.sort, null, 50, f.view))
          with ordinality as q(item, position)
        where q.item->>'status' = case when f.view = 'active' then 'approved' else 'answered' end
      ))
      from (values ('active','top'), ('active','recent'), ('answered','top'), ('answered','recent')) f(view, sort)
    ) end,
    'surveys', coalesce((
      select jsonb_agg(
        jsonb_build_object('id', s.id, 'question', s.question, 'kind', s.kind,
          'mode', s.mode, 'status', s.status, 'resultsPublic', s.results_public)
        || case when s.kind = 'rating' then jsonb_build_object(
             'ratingMinLabel', s.rating_min_label, 'ratingMaxLabel', s.rating_max_label)
             else '{}'::jsonb end
        || case when s.status = 'closed' and s.correct_option_id is not null then
             jsonb_build_object('correctOptionId', s.correct_option_id) else '{}'::jsonb end
        || case when s.results_public then public.survey_results(s.id, r.id)
             when s.kind = 'word_cloud' then '{}'::jsonb
             else jsonb_build_object('options', (
               select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'position', o.position)
                 || case when s.kind = 'rating' then jsonb_build_object('score', o.score)
                         else '{}'::jsonb end order by o.position, o.id), '[]'::jsonb)
               from public.survey_options o where o.survey_id = s.id
             )) end
        order by s.launched_at, s.id
      )
      from visible_surveys s
      where s.status = 'live' or (not s.any_live and s.closed_at = s.latest_close and s.results_public)
    ), '[]'::jsonb)
  )
  from room r
  left join public.room_stats stats on stats.room_id = r.id and r.status <> 'prepared';
$$;

revoke all on function public.active_rooms(uuid),
  public.require_room_slot(uuid,integer),
  public.organization_room_deadline(timestamptz,timestamptz,boolean,timestamptz),
  public.open_due_room(uuid,uuid,timestamptz,text,integer,boolean,integer),
  public.open_due_workspace_rooms(uuid,text,integer,boolean,integer),
  public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean,boolean,integer),
  public.set_room_schedule(uuid,uuid,text,timestamptz,text,text,boolean,boolean,integer),
  public.save_room_schedule(uuid,uuid,text,jsonb,timestamptz,text,text,boolean,boolean,integer) from public,anon,authenticated;
grant execute on function public.active_rooms(uuid),
  public.require_room_slot(uuid,integer),
  public.organization_room_deadline(timestamptz,timestamptz,boolean,timestamptz),
  public.open_due_room(uuid,uuid,timestamptz,text,integer,boolean,integer),
  public.open_due_workspace_rooms(uuid,text,integer,boolean,integer),
  public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean,boolean,integer),
  public.set_room_schedule(uuid,uuid,text,timestamptz,text,text,boolean,boolean,integer),
  public.save_room_schedule(uuid,uuid,text,jsonb,timestamptz,text,text,boolean,boolean,integer) to service_role;

commit;
