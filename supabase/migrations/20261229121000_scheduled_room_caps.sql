begin;
set local lock_timeout = '5s';

-- Keep the creation logic from 20261228100000 in one place. New member calls
-- supply the participant cap alongside branding and AI. Retrying a request
-- returns the original room without changing its caps.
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

create or replace function public.duplicate_room_with_cap(
  p_workspace_id uuid,p_source_room_id uuid,p_code text,p_request_id uuid,
  p_prepared_limit integer,p_participant_cap integer,
  p_ai_allowance integer default null,p_branding boolean default false
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare source public.rooms; target public.rooms; s public.surveys; copy_id uuid;
begin
  if p_participant_cap is null or p_participant_cap < 1 then raise exception 'invalid_limit'; end if;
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
    status,opened_at,participant_cap,request_id,duplicated_from,branding_enabled,answers_by_email,vote_limit,question_minutes)
  values(p_workspace_id,p_code,source.name,source.description,source.moderation<>'none',source.moderation,
    case when source.moderation='ai' then p_ai_allowance else null end,'prepared',null,p_participant_cap,p_request_id,source.id,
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

-- Existing callers retain the original signatures, defaults and the historical
-- rooms.participant_cap default of 100. No plan is inferred from branding or AI.
create or replace function public.prepare_room(
  p_workspace_id uuid,p_code text,p_name text,p_moderated boolean,
  p_starts_at timestamptz default null,p_request_id uuid default null,
  p_prepared_limit integer default null,p_starts_tz text default null,
  p_moderation text default null,p_ai_allowance integer default null,
  p_branding boolean default false,p_answers_by_email boolean default null,
  p_active_limit integer default null,
  p_vote_limit integer default null,p_question_minutes integer default null
) returns public.rooms language sql security invoker set search_path='' as $$
  select public.prepare_room_with_cap(
    p_workspace_id,p_code,p_name,p_moderated,100,p_starts_at,p_request_id,
    p_prepared_limit,p_starts_tz,p_moderation,p_ai_allowance,p_branding,
    p_answers_by_email,p_active_limit,p_vote_limit,p_question_minutes);
$$;

create or replace function public.duplicate_room(
  p_workspace_id uuid,p_source_room_id uuid,p_code text,p_request_id uuid,
  p_prepared_limit integer,p_ai_allowance integer default null,p_branding boolean default false
) returns public.rooms language sql security invoker set search_path='' as $$
  select public.duplicate_room_with_cap(
    p_workspace_id,p_source_room_id,p_code,p_request_id,p_prepared_limit,100,p_ai_allowance,p_branding);
$$;

-- Only for an automatic start whose billing lookup failed. Read the stamps
-- under the same locks and in the same order as open_due_room. Delegate the
-- occurrence check, session transition and demo exclusion to that function.
-- Verified plans (including Free) continue to use open_due_room directly.
create or replace function public.open_due_room_with_saved_caps(
  p_workspace_id uuid,p_room_id uuid,p_expected_start timestamptz,p_demo_code text,
  p_free_participant_cap integer,p_free_ai_allowance integer
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms;
begin
  perform 1 from public.workspaces where id=p_workspace_id and kind='organization' for update;
  if not found then return null; end if;
  select * into v_room from public.rooms where id=p_room_id and workspace_id=p_workspace_id for update;
  if not found then return null; end if;
  return public.open_due_room(p_workspace_id,p_room_id,p_expected_start,p_demo_code,
    coalesce(v_room.participant_cap,p_free_participant_cap),coalesce(v_room.branding_enabled,false),
    coalesce(v_room.ai_question_allowance,p_free_ai_allowance));
end; $$;

revoke all on function public.prepare_room_with_cap(uuid,text,text,boolean,integer,timestamptz,uuid,integer,text,text,integer,boolean,boolean,integer,integer,integer),
  public.duplicate_room_with_cap(uuid,uuid,text,uuid,integer,integer,integer,boolean),
  public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean,boolean,integer,integer,integer),
  public.duplicate_room(uuid,uuid,text,uuid,integer,integer,boolean),
  public.open_due_room_with_saved_caps(uuid,uuid,timestamptz,text,integer,integer) from public,anon,authenticated;
grant execute on function public.prepare_room_with_cap(uuid,text,text,boolean,integer,timestamptz,uuid,integer,text,text,integer,boolean,boolean,integer,integer,integer),
  public.duplicate_room_with_cap(uuid,uuid,text,uuid,integer,integer,integer,boolean),
  public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean,boolean,integer,integer,integer),
  public.duplicate_room(uuid,uuid,text,uuid,integer,integer,boolean),
  public.open_due_room_with_saved_caps(uuid,uuid,timestamptz,text,integer,integer) to service_role;

commit;
