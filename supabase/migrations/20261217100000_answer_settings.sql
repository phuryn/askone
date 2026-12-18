begin;
set local lock_timeout = '3s';

-- Only an explicit New room choice belongs to the organization. A null preference
-- distinguishes "never chosen" from an unchecked box. No backfill from old rooms.
alter table public.workspaces add column if not exists last_answers_by_email boolean
  check (kind='organization' or last_answers_by_email is null);
alter table public.rooms add column if not exists answers_by_email boolean not null default false;

-- Replace each old signature in the same transaction. The trailing default keeps
-- deployed callers working without ambiguous PostgREST overloads. Omission creates
-- an off room without changing the preference. A retry never compares a mutable
-- email setting or reapplies it to either row.
drop function if exists public.open_room(uuid,text,text,integer,integer,boolean,uuid,boolean,text,integer);
create or replace function public.open_room(
  p_workspace_id uuid,p_code text,p_name text,p_participant_cap integer,
  p_open_limit integer,p_moderated boolean,p_request_id uuid default null,
  p_branding boolean default false,p_moderation text default null,
  p_ai_allowance integer default null,p_answers_by_email boolean default null
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_count integer; v_moderation text; v_saved boolean;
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
  if p_open_limit is null or p_open_limit < 1 then raise exception 'invalid_limit'; end if;
  select count(*) into v_count from public.rooms where workspace_id=p_workspace_id and status='open';
  if v_count >= p_open_limit then raise exception 'room_limit_reached' using errcode='P0005'; end if;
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

drop function if exists public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean);
create or replace function public.prepare_room(
  p_workspace_id uuid,p_code text,p_name text,p_moderated boolean,
  p_starts_at timestamptz default null,p_request_id uuid default null,
  p_prepared_limit integer default null,p_starts_tz text default null,
  p_moderation text default null,p_ai_allowance integer default null,
  p_branding boolean default false,p_answers_by_email boolean default null
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_count integer; v_moderation text; v_saved boolean;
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
    status,opened_at,starts_at,starts_tz,request_id,branding_enabled,answers_by_email)
  values(p_workspace_id,p_code,p_name,v_moderation<>'none',v_moderation,
    case when v_moderation='ai' then p_ai_allowance else null end,
    'prepared',null,p_starts_at,p_starts_tz,p_request_id,coalesce(p_branding,false),coalesce(p_answers_by_email,false)) returning * into v_room;
  if p_answers_by_email is not null and p_answers_by_email is distinct from v_saved then
    update public.workspaces set last_answers_by_email=p_answers_by_email where id=p_workspace_id;
  end if;
  return v_room;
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
    status,opened_at,request_id,duplicated_from,branding_enabled,answers_by_email)
  values(p_workspace_id,p_code,source.name,source.description,source.moderation<>'none',source.moderation,
    case when source.moderation='ai' then p_ai_allowance else null end,'prepared',null,p_request_id,source.id,
    coalesce(p_branding,false),source.answers_by_email)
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

-- REST and MCP share this wrapper. Pass the preference read under the same lock.
-- It is already the saved value, so neither branch writes a preference, even
-- when it is still null. It is not part of the caller's immutable payload.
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
    v_room := public.prepare_room(p_workspace_id,p_code,p_name,p_moderation<>'none',null,
      p_request_id,p_prepared_limit,null,p_moderation,p_ai_allowance,p_branding,v_saved);
  end if;
  update public.rooms set description=p_description,api_creation_payload=v_payload
    where id=v_room.id returning * into v_room;
  return v_room;
end; $$;

-- A room can become the configured demo after it was created. Its first reset
-- clears any earlier choice under the same room lock used by the setter.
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
  update public.rooms set opened_at=clock_timestamp(),answers_by_email=false where id=r.id;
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

-- The member action checks room:manage and supplies the configured demo code.
-- Lock workspace then room, and check the reset marker *after* obtaining the
-- room lock so a concurrent first reset cannot be missed.
create or replace function public.set_room_answers_by_email(
  p_workspace_id uuid,p_room_id uuid,p_answers_by_email boolean,p_demo_code text default null
) returns boolean language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.workspaces where id=p_workspace_id and kind='organization' for update;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  perform 1 from public.rooms where id=p_room_id and workspace_id=p_workspace_id
    and code is distinct from p_demo_code for update;
  if not found or exists(select 1 from public.demo_room_resets where room_id=p_room_id) then
    raise exception 'room_not_found' using errcode='PT404';
  end if;
  if p_answers_by_email is null then raise exception 'invalid_request'; end if;
  update public.rooms set answers_by_email=p_answers_by_email where id=p_room_id and workspace_id=p_workspace_id;
  return p_answers_by_email;
end; $$;

revoke all on function public.open_room(uuid,text,text,integer,integer,boolean,uuid,boolean,text,integer,boolean) from public,anon,authenticated;
grant execute on function public.open_room(uuid,text,text,integer,integer,boolean,uuid,boolean,text,integer,boolean) to service_role;
revoke all on function public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean,boolean) from public,anon,authenticated;
grant execute on function public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean,boolean) to service_role;
revoke all on function public.duplicate_room(uuid,uuid,text,uuid,integer,integer,boolean) from public,anon,authenticated;
grant execute on function public.duplicate_room(uuid,uuid,text,uuid,integer,integer,boolean) to service_role;
revoke all on function public.api_create_room(uuid,text,text,text,boolean,integer,integer,integer,boolean,integer,uuid,text) from public,anon,authenticated;
grant execute on function public.api_create_room(uuid,text,text,text,boolean,integer,integer,integer,boolean,integer,uuid,text) to service_role;
revoke all on function public.reset_demo_room(text,text) from public,anon,authenticated;
grant execute on function public.reset_demo_room(text,text) to service_role;
revoke all on function public.set_room_answers_by_email(uuid,uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.set_room_answers_by_email(uuid,uuid,boolean,text) to service_role;

commit;
