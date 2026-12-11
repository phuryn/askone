-- Phase 014 stage 1 (owner, 2026-12-07): a room is branded from the moment it exists, and the public
-- snapshot says so.
--
-- 1. prepare_room and duplicate_room stamp rooms.branding_enabled from the caller's `branding` entitlement,
--    as open_room, open_prepared_room and reopen already do. A prepared room's public page showed AskOne's
--    acquisition line even for a Premium organization, because nothing stamped it before opening. Opening
--    still re-stamps, so a prepared room created on Free and opened on Premium is branded, and the reverse.
--    A request_id replay returns the stored row without comparing the stamp: it is an entitlement, not part
--    of the creation payload.
--    api_create_room passes its p_branding through to prepare_room as well.
-- 2. public_room_snapshot returns 'branded' (the stamp itself), independent of whether a logo exists, so every
--    promotion checks the stamp instead of "no logo". A Premium room without a logo showed our line.
--
-- Both functions gain a trailing parameter, so the old signatures are dropped first: two overloads with
-- defaults make PostgREST's named-argument call ambiguous.

drop function if exists public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer);
create or replace function public.prepare_room(
  p_workspace_id uuid,p_code text,p_name text,p_moderated boolean,
  p_starts_at timestamptz default null,p_request_id uuid default null,
  p_prepared_limit integer default null,p_starts_tz text default null,
  p_moderation text default null,p_ai_allowance integer default null,
  p_branding boolean default false
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_count integer; v_moderation text;
begin
  v_moderation := coalesce(p_moderation,case when p_moderated then 'manual' else 'none' end);
  if v_moderation not in ('none','manual','ai')
    or p_moderated is distinct from (v_moderation <> 'none') then raise exception 'invalid_moderation'; end if;
  if v_moderation='ai' and (p_ai_allowance is null or p_ai_allowance < 1) then raise exception 'invalid_limit'; end if;
  perform 1 from public.workspaces where id=p_workspace_id for update;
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
    status,opened_at,starts_at,starts_tz,request_id,branding_enabled)
  values(p_workspace_id,p_code,p_name,v_moderation<>'none',v_moderation,
    case when v_moderation='ai' then p_ai_allowance else null end,
    'prepared',null,p_starts_at,p_starts_tz,p_request_id,coalesce(p_branding,false)) returning * into v_room;
  return v_room;
end; $$;

drop function if exists public.duplicate_room(uuid,uuid,text,uuid,integer,integer);
create or replace function public.duplicate_room(
  p_workspace_id uuid,p_source_room_id uuid,p_code text,p_request_id uuid,
  p_prepared_limit integer,p_ai_allowance integer default null,p_branding boolean default false
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare source public.rooms; target public.rooms; s public.surveys; copy_id uuid;
begin
  if p_request_id is null then raise exception 'invalid_request'; end if;
  if p_prepared_limit is null or p_prepared_limit < 1 then raise exception 'invalid_limit'; end if;
  perform 1 from public.workspaces where id=p_workspace_id for update;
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
    status,opened_at,request_id,duplicated_from,branding_enabled)
  values(p_workspace_id,p_code,source.name,source.description,source.moderation<>'none',source.moderation,
    case when source.moderation='ai' then p_ai_allowance else null end,'prepared',null,p_request_id,source.id,coalesce(p_branding,false))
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

create or replace function public.public_room_snapshot(
  p_code text,p_token_hash text default null,p_sort text default 'top',p_after jsonb default null,
  p_limit integer default 50,p_view text default null
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare r public.rooms; p public.participants; s record; banned boolean; banned_until timestamptz; name_blocked_until timestamptz; waiting integer;
  v_survey public.surveys; v_survey_json jsonb := null; v_mine jsonb; v_snapshot jsonb;
  v_live public.surveys; v_live_json jsonb; v_live_mine jsonb; v_surveys_json jsonb := '[]'::jsonb;
  v_any_live boolean; v_batch timestamptz;
begin
  if p_view is not null and p_view not in ('active','answered') then
    raise exception 'invalid_question_view';
  end if;
  select * into r from public.rooms where code=upper(p_code);
  if not found then return null; end if;
  if r.status='prepared' then
    v_snapshot := jsonb_build_object(
      'room',jsonb_build_object('code',r.code,'name',r.name,'status',r.status,'cap',r.participant_cap,
      'branded',r.branding_enabled,
      'logoKey',case when r.branding_enabled then (select key from public.workspace_logos where workspace_id=r.workspace_id) else null end,
        'moderated',r.moderated,'opened_at',r.opened_at,'closed_at',r.closed_at,
        'starts_at',r.starts_at,'starts_tz',r.starts_tz,'here',0,'questionCount',0),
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
  select * into s from public.room_stats where room_id=r.id;
  select count(*) into waiting from public.questions where room_id=r.id and participant_id=p.id and status='pending';
  if not banned then
    -- Keep the deployed singular contract byte-for-byte in meaning: one live
    -- survey selected by id descending, otherwise the most recently closed.
    select * into v_survey from public.surveys where room_id=r.id and status in ('live','closed')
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
    select exists(select 1 from public.surveys where room_id=r.id and status='live') into v_any_live;
    if not v_any_live then
      select max(closed_at) into v_batch from public.surveys where room_id=r.id and status='closed';
    end if;
    for v_live in
      select * from public.surveys where room_id=r.id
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
      'logoKey',case when r.branding_enabled then (select key from public.workspace_logos where workspace_id=r.workspace_id) else null end,
      'moderated',r.moderated,'opened_at',r.opened_at,'closed_at',r.closed_at,'starts_at',r.starts_at,'starts_tz',r.starts_tz,
      'here',case when banned then 0 else coalesce(s.here_now,0) end,
      'questionCount',case when banned then 0 else coalesce(s.question_count,0) end),
    'questions',case when banned then '[]'::jsonb else public.question_feed(r.id,p.id,false,p_sort,p_after,p_limit,p_view) end,
    'visitorName',p.display_name,'banned',banned,'bannedUntil',banned_until,'nameBlockedUntil',name_blocked_until,
    'waitingOnModeration',case when banned then 0 else waiting end,
    'survey',v_survey_json,'surveys',v_surveys_json);
  if p_view is null then return v_snapshot; end if;
  return v_snapshot || jsonb_build_object(
    'answeredCount',case when banned then 0 else coalesce(s.answered_count,0) end
  );
end; $$;

-- The host API's prepared rooms are stamped too; its open path already passed p_branding to open_room.
create or replace function public.api_create_room(
  p_workspace_id uuid,p_code text,p_name text,p_moderation text,p_open boolean,
  p_open_limit integer,p_prepared_limit integer,p_participant_cap integer,
  p_branding boolean,p_ai_allowance integer,p_request_id uuid,p_description text default null
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_payload jsonb;
begin
  perform 1 from public.workspaces where id=p_workspace_id and kind='organization' for update;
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
      p_moderation<>'none',p_request_id,p_branding,p_moderation,p_ai_allowance);
  else
    v_room := public.prepare_room(p_workspace_id,p_code,p_name,p_moderation<>'none',null,
      p_request_id,p_prepared_limit,null,p_moderation,p_ai_allowance,p_branding);
  end if;
  update public.rooms set description=p_description,api_creation_payload=v_payload
    where id=v_room.id returning * into v_room;
  return v_room;
end; $$;

revoke all on function public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean) from public,anon,authenticated;
revoke all on function public.duplicate_room(uuid,uuid,text,uuid,integer,integer,boolean) from public,anon,authenticated;
grant execute on function public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean) to service_role;
grant execute on function public.duplicate_room(uuid,uuid,text,uuid,integer,integer,boolean) to service_role;
