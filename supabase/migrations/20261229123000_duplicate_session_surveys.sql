begin;
set local lock_timeout = '5s';

-- Match the session quota in 20261229100100. A closed room retains its last
-- current_session_id. Drafts have no session, including in a prepared room.
-- duplicate_room delegates here. Preserve source positions and quiz keys.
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
  for s in
    select * from public.surveys
      where room_id=source.id and (status='draft' or session_id=source.current_session_id)
      order by position,id
  loop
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

revoke all on function public.duplicate_room_with_cap(uuid,uuid,text,uuid,integer,integer,integer,boolean) from public,anon,authenticated;
grant execute on function public.duplicate_room_with_cap(uuid,uuid,text,uuid,integer,integer,integer,boolean) to service_role;

-- 20261229122000 revoked the sequences that exist. Sequences created later by
-- the migration role must not regain Supabase's default browser grants either.
alter default privileges for role postgres in schema public
  revoke all on sequences from public, anon, authenticated;

commit;
