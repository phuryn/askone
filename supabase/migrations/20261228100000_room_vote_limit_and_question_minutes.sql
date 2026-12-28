begin;
set local lock_timeout = '5s';

-- Existing rooms have unlimited votes and no timer.
alter table public.rooms
  add column if not exists vote_limit integer check (vote_limit between 1 and 5),
  add column if not exists question_minutes integer check (question_minutes in (3,5,8,10));

create or replace function public.check_room_discussion_settings()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if new.vote_limit is not null or new.question_minutes is not null then
    if not exists (select 1 from public.workspaces w where w.id=new.workspace_id and w.kind='organization')
      or exists (select 1 from public.demo_room_resets d where d.room_id=new.id) then
      raise exception 'room_settings_unavailable' using errcode='23514';
    end if;
  end if;
  return new;
end; $$;

drop trigger if exists check_room_discussion_settings on public.rooms;
create trigger check_room_discussion_settings
  before insert or update of workspace_id,vote_limit,question_minutes on public.rooms
  for each row execute function public.check_room_discussion_settings();

-- Each control saves independently. A stale copy of the other setting
-- must never overwrite a change from a second tab.
create or replace function public.set_room_discussion_setting(
  p_workspace_id uuid,p_room_id uuid,p_setting text,p_value integer,p_demo_code text default null
) returns void language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.workspaces where id=p_workspace_id and kind='organization' for update;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  perform 1 from public.rooms where id=p_room_id and workspace_id=p_workspace_id
    and code is distinct from p_demo_code for update;
  if not found or exists(select 1 from public.demo_room_resets where room_id=p_room_id) then
    raise exception 'room_not_found' using errcode='PT404';
  end if;
  if p_setting='vote_limit' then
    update public.rooms set vote_limit=p_value where id=p_room_id and workspace_id=p_workspace_id;
  elsif p_setting='question_minutes' then
    update public.rooms set question_minutes=p_value where id=p_room_id and workspace_id=p_workspace_id;
  else
    raise exception 'invalid_room_setting' using errcode='PT400';
  end if;
end; $$;

-- Keep a single signature per RPC. The trailing defaults preserve deployed
-- callers, including api_create_room, which sets neither option.
drop function if exists public.open_using_reservation(uuid,text,timestamptz,text,text,integer,integer,boolean,uuid,text,text,text,uuid,integer,boolean);
drop function if exists public.open_room(uuid,text,text,integer,integer,boolean,uuid,boolean,text,integer,boolean);
drop function if exists public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean,boolean,integer);

create or replace function public.open_room(
  p_workspace_id uuid,p_code text,p_name text,p_participant_cap integer,
  p_open_limit integer,p_moderated boolean,p_request_id uuid default null,
  p_branding boolean default false,p_moderation text default null,
  p_ai_allowance integer default null,p_answers_by_email boolean default null,
  p_vote_limit integer default null,p_question_minutes integer default null
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_moderation text; v_saved boolean;
begin
  v_moderation := coalesce(p_moderation,case when p_moderated then 'manual' else 'none' end);
  if v_moderation not in ('none','manual','ai')
    or p_moderated is distinct from (v_moderation <> 'none') then raise exception 'invalid_moderation'; end if;
  if v_moderation='ai' and (p_ai_allowance is null or p_ai_allowance < 1) then raise exception 'invalid_limit'; end if;
  select last_answers_by_email into v_saved from public.workspaces
    where id=p_workspace_id and (kind='organization' or
      (p_answers_by_email is null and p_vote_limit is null and p_question_minutes is null)) for update;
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
    ai_question_allowance,request_id,branding_enabled,answers_by_email,vote_limit,question_minutes)
  values(p_workspace_id,p_code,p_name,p_participant_cap,v_moderation<>'none',v_moderation,
    case when v_moderation='ai' then p_ai_allowance else null end,p_request_id,coalesce(p_branding,false),
    coalesce(p_answers_by_email,false),p_vote_limit,p_question_minutes)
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
  select count(*) into v_count from public.rooms where workspace_id=p_workspace_id and status='prepared';
  if v_count >= p_prepared_limit then raise exception 'prepared_room_limit_reached' using errcode='P0005'; end if;
  if v_kind='organization' and p_starts_at is not null then
    perform public.require_room_slot(p_workspace_id,p_active_limit);
  end if;
  insert into public.rooms(workspace_id,code,name,moderated,moderation,ai_question_allowance,
    status,opened_at,starts_at,starts_tz,request_id,branding_enabled,answers_by_email,
    vote_limit,question_minutes,schedule_auto_open,prepare_creation_start)
  values(p_workspace_id,p_code,p_name,v_moderation<>'none',v_moderation,
    case when v_moderation='ai' then p_ai_allowance else null end,
    'prepared',null,p_starts_at,p_starts_tz,p_request_id,coalesce(p_branding,false),coalesce(p_answers_by_email,false),
    p_vote_limit,p_question_minutes,v_kind='organization' and p_starts_at is not null,
    case when p_request_id is not null then v_start end)
    returning * into v_room;
  if p_answers_by_email is not null and p_answers_by_email is distinct from v_saved then
    update public.workspaces set last_answers_by_email=p_answers_by_email where id=p_workspace_id;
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
    v_holder := public.set_room_schedule(p_workspace_id,v_holder.id,p_demo_code,
      v_holder.starts_at,v_holder.starts_tz,p_auto_open => false);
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

create or replace function public.duplicate_room(
  p_workspace_id uuid,p_source_room_id uuid,p_code text,p_request_id uuid,
  p_prepared_limit integer,p_ai_allowance integer default null,p_branding boolean default false
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare source public.rooms; target public.rooms; s public.surveys; copy_id uuid;
begin
  if p_request_id is null then raise exception 'invalid_request'; end if;
  if p_prepared_limit is null or p_prepared_limit < 1 then raise exception 'invalid_limit'; end if;
  perform 1 from public.workspaces where id=p_workspace_id and kind='organization' for update;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  select * into source from public.rooms where id=p_source_room_id and workspace_id=p_workspace_id for update;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  if source.moderation='ai' and (p_ai_allowance is null or p_ai_allowance < 1) then raise exception 'invalid_limit'; end if;
  select * into target from public.rooms where workspace_id=p_workspace_id and request_id=p_request_id for update;
  if found then
    if target.duplicated_from is distinct from source.id then raise exception 'request_conflict'; end if;
    return target;
  end if;
  if (select count(*) from public.rooms where workspace_id=p_workspace_id and status='prepared') >= p_prepared_limit then
    raise exception 'prepared_room_limit_reached' using errcode='P0005';
  end if;
  insert into public.rooms(workspace_id,code,name,description,moderated,moderation,ai_question_allowance,
    status,opened_at,request_id,duplicated_from,branding_enabled,answers_by_email,vote_limit,question_minutes)
  values(p_workspace_id,p_code,source.name,source.description,source.moderation<>'none',source.moderation,
    case when source.moderation='ai' then p_ai_allowance else null end,'prepared',null,p_request_id,source.id,
    coalesce(p_branding,false),source.answers_by_email,source.vote_limit,source.question_minutes)
  returning * into target;
  for s in select * from public.surveys where room_id=source.id order by position,id loop
    insert into public.surveys(room_id,kind,mode,question,results_public,rating_min_label,rating_max_label,position)
      values(target.id,s.kind,s.mode,s.question,s.results_public,s.rating_min_label,s.rating_max_label,s.position)
      returning id into copy_id;
    insert into public.survey_options(survey_id,label,score,position)
      select copy_id,label,score,position from public.survey_options where survey_id=s.id;
    update public.surveys set correct_option_id=(select fresh.id from public.survey_options original
      join public.survey_options fresh on fresh.survey_id=copy_id and fresh.position=original.position
      where original.id=s.correct_option_id) where id=copy_id;
  end loop;
  return target;
end; $$;

-- An existing room can become the demo. Clear both choices before seeding votes.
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
  update public.rooms set opened_at=clock_timestamp(),answers_by_email=false,
    vote_limit=null,question_minutes=null where id=r.id;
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

-- Votes stay on answered and hidden questions. They spend a place again
-- if the question returns to the queue. Follow the question's session, even
-- before a returning participant has been admitted to the new session.
create or replace function public.participant_session_votes(p_room_id uuid,p_participant_id uuid)
returns table(voted uuid[],open_vote_count integer)
language sql stable security invoker set search_path='' as $$
  select coalesce(array_agg(v.question_id),'{}'::uuid[]),
    (count(*) filter (where q.status in ('pending','approved')))::integer
  from public.votes v
  join public.questions q on q.id=v.question_id
  join public.rooms r on r.id=q.room_id and r.current_session_id=q.session_id
  where q.room_id=p_room_id and v.participant_id=p_participant_id;
$$;

create or replace function public.ask_question(
  p_room_id uuid,p_participant_id uuid,p_body text,p_request_id uuid default null,
  p_ai_allowance integer default null
) returns public.questions language plpgsql security invoker set search_path='' as $$
declare v_q public.questions; v_room public.rooms; v_day date := (pg_catalog.now() at time zone 'UTC')::date; v_count integer;
begin
  perform public.lock_participant(p_room_id,p_participant_id);
  if p_request_id is not null then
    select * into v_q from public.questions where room_id=p_room_id and participant_id=p_participant_id and request_id=p_request_id;
    if found then
      if v_q.body <> p_body then raise exception 'request_conflict'; end if;
      return v_q;
    end if;
  end if;
  select * into v_room from public.rooms where id=p_room_id;
  if v_room.moderation='ai' then
    if p_ai_allowance is null or p_ai_allowance < 1 or p_ai_allowance is distinct from v_room.ai_question_allowance then
      raise exception 'invalid_limit';
    end if;
    insert into public.ai_moderation_usage(workspace_id,day,count) values(v_room.workspace_id,v_day,1)
      on conflict(workspace_id,day) do update set count=public.ai_moderation_usage.count+1
      where public.ai_moderation_usage.count < p_ai_allowance returning count into v_count;
  end if;
  insert into public.questions(room_id,participant_id,body,vote_count,status,request_id,moderation_source,ai_usage_day)
  values(p_room_id,p_participant_id,p_body,case when v_room.vote_limit is null then 1 else 0 end,
    case when v_room.moderation='none' then 'approved' else 'pending' end,p_request_id,
    case when v_room.moderation='ai' and v_count is not null then 'ai' else 'person' end,
    case when v_room.moderation='ai' and v_count is not null then v_day else null end)
  returning * into v_q;
  if v_room.vote_limit is null then
    insert into public.votes(question_id,participant_id) values(v_q.id,p_participant_id);
  end if;
  return v_q;
end; $$;

create or replace function public.set_vote(p_question_id uuid,p_participant_id uuid,p_voted boolean)
returns table(votes integer,voted boolean) language plpgsql security invoker set search_path = '' as $$
declare v_room uuid; v_p public.participants; v_q public.questions; v_changed integer; v_limit integer;
begin
  if p_voted is null then raise exception 'invalid_vote'; end if;
  select room_id into v_room from public.questions where id=p_question_id;
  v_p := public.lock_participant(v_room,p_participant_id);
  select * into v_q from public.questions
    where id=p_question_id and room_id=v_room and session_id=v_p.session_id
      and (status='approved' or (status='pending' and participant_id=p_participant_id)) for update;
  if not found then raise exception 'question_not_in_room' using errcode='P0002'; end if;
  if p_voted then
    -- lock_participant serializes the same visitor across different questions
    -- and holds the room for share against settings and session changes.
    -- Both cast_vote and toggle_vote delegate here. Replaying a vote at or
    -- above the limit is still a success, even after the host lowers it.
    select vote_limit into v_limit from public.rooms where id=v_room;
    if v_limit is not null and not exists (
      select 1 from public.votes where question_id=p_question_id and participant_id=p_participant_id
    ) then
      if (select s.open_vote_count from public.participant_session_votes(v_room,p_participant_id) s) >= v_limit then
        raise exception 'vote_limit_reached' using errcode='PT409';
      end if;
    end if;
    insert into public.votes(question_id,participant_id) values(p_question_id,p_participant_id) on conflict do nothing;
    get diagnostics v_changed = row_count;
  else
    delete from public.votes where question_id=p_question_id and participant_id=p_participant_id;
    get diagnostics v_changed = row_count;
    v_changed := -v_changed;
  end if;
  update public.questions set vote_count=vote_count+v_changed where id=p_question_id returning * into v_q;
  return query select v_q.vote_count,p_voted;
end; $$;

-- The initial snapshot and the shared copy carry only the room's limit.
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
      'voteLimit',r.vote_limit,'branded',r.branding_enabled,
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
      'voteLimit',r.vote_limit,'branded',r.branding_enabled,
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
      'voteLimit', r.vote_limit, 'branded', r.branding_enabled,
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

-- Only cookie-aware reads get the visitor's IDs and count. The light poll
-- also picks up votes returned by moderation outside the visible page.
create or replace function public.participant_room_feed(
  p_code text, p_token_hash text default null, p_sort text default 'top',
  p_after jsonb default null, p_view text default 'active'
)
returns jsonb language sql stable security invoker set search_path='' as $$
  with snapshot as materialized (
    select public.public_room_snapshot(p_code, p_token_hash, p_sort, p_after, 50, p_view) as body
  )
  select (body - 'sessionId') || jsonb_build_object(
    'readAt', extract(epoch from statement_timestamp()) * 1000,
    'mine', coalesce((select jsonb_agg(q.id) from public.questions q
      where q.room_id = p.room_id and q.session_id=r.current_session_id and q.participant_id = p.id
        and (q.status <> 'hidden' or q.moderation_source = 'ai')), '[]'::jsonb),
    'voted', votes.voted, 'openVoteCount', votes.open_vote_count,
    'choices', coalesce((select jsonb_object_agg(a.survey_id, a.options) from (
      select a.survey_id, jsonb_agg(a.option_id order by a.option_id) as options
      from public.survey_answers a join public.surveys s on s.id=a.survey_id and s.session_id=r.current_session_id
      where a.room_id = p.room_id and a.participant_id = p.id group by a.survey_id
    ) a), '{}'::jsonb),
    'clouds', coalesce((select jsonb_agg(a.survey_id) from public.survey_text_answers a
      join public.surveys s on s.id=a.survey_id and s.session_id=r.current_session_id
      where a.room_id = p.room_id and a.participant_id = p.id), '[]'::jsonb)
  )
  from snapshot
  left join public.rooms r on r.code = upper(p_code) and r.status <> 'prepared'
    and not (body->>'banned')::boolean
  left join public.participants p on p.room_id = r.id and p.token_hash = p_token_hash
  cross join lateral public.participant_session_votes(r.id,p.id) votes;
$$;

create or replace function public.participant_waiting_state(p_code text, p_token_hash text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'readAt', extract(epoch from statement_timestamp()) * 1000,
    'banExpiresAt', b.expires_at,
    'nameBlockedUntil', public.participant_name_block_expiry(r.workspace_id, p_token_hash),
    'questions', case when r.status = 'open' then coalesce((
      select jsonb_agg(jsonb_build_object('id', q.id, 'status', q.status) order by q.id)
      from public.questions q
      where q.room_id = r.id and q.session_id=r.current_session_id and q.participant_id = p.id
        and (q.status in ('pending', 'approved', 'answered') or (q.status = 'hidden' and q.moderation_source = 'ai'))
    ), '[]'::jsonb) end
  ) || case when r.status='open' and r.vote_limit is not null and b.expires_at is null then (
    select jsonb_build_object('voted',v.voted,'openVoteCount',v.open_vote_count)
    from public.participant_session_votes(r.id,p.id) v
  ) else '{}'::jsonb end
  from public.rooms r
  left join public.participants p on p.room_id = r.id and p.token_hash = p_token_hash
  left join public.participant_bans b on b.workspace_id=r.workspace_id
    and b.token_hash=p_token_hash and b.expires_at > now()
  where r.code = upper(p_code);
$$;

revoke all on function public.check_room_discussion_settings(),
  public.set_room_discussion_setting(uuid,uuid,text,integer,text),
  public.open_room(uuid,text,text,integer,integer,boolean,uuid,boolean,text,integer,boolean,integer,integer),
  public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean,boolean,integer,integer,integer),
  public.open_using_reservation(uuid,text,timestamptz,text,text,integer,integer,boolean,uuid,text,text,text,uuid,integer,boolean,integer,integer),
  public.duplicate_room(uuid,uuid,text,uuid,integer,integer,boolean),
  public.reset_demo_room(text,text),
  public.participant_session_votes(uuid,uuid),
  public.ask_question(uuid,uuid,text,uuid,integer),
  public.set_vote(uuid,uuid,boolean),
  public.public_room_snapshot(text,text,text,jsonb,integer,text),
  public.shared_room_feed(text),
  public.participant_room_feed(text,text,text,jsonb,text),
  public.participant_waiting_state(text,text)
  from public,anon,authenticated;
grant execute on function public.check_room_discussion_settings(),
  public.set_room_discussion_setting(uuid,uuid,text,integer,text),
  public.open_room(uuid,text,text,integer,integer,boolean,uuid,boolean,text,integer,boolean,integer,integer),
  public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean,boolean,integer,integer,integer),
  public.open_using_reservation(uuid,text,timestamptz,text,text,integer,integer,boolean,uuid,text,text,text,uuid,integer,boolean,integer,integer),
  public.duplicate_room(uuid,uuid,text,uuid,integer,integer,boolean),
  public.reset_demo_room(text,text),
  public.participant_session_votes(uuid,uuid),
  public.ask_question(uuid,uuid,text,uuid,integer),
  public.set_vote(uuid,uuid,boolean),
  public.public_room_snapshot(text,text,text,jsonb,integer,text),
  public.shared_room_feed(text),
  public.participant_room_feed(text,text,text,jsonb,text),
  public.participant_waiting_state(text,text)
  to service_role;

commit;
