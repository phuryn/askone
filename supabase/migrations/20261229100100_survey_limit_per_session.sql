begin;
set local lock_timeout = '5s';

create or replace function public.create_survey(
  p_room_id uuid,p_question text,p_mode text,p_results_public boolean,p_options text[],p_request_id uuid default null,
  p_kind text default 'choice',p_scores integer[] default null,p_correct_position integer default null,
  p_rating_min_label text default null,p_rating_max_label text default null
) returns public.surveys language plpgsql security invoker set search_path='' as $$
declare v_s public.surveys; v_options text[]; v_count integer; v_position integer; v_session uuid;
begin
  select current_session_id into v_session from public.rooms where id=p_room_id for update;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  if p_request_id is not null then
    select * into v_s from public.surveys where room_id=p_room_id and request_id=p_request_id;
    -- A11: fields may have been edited since creation; replay is the resource.
    if found then return v_s; end if;
  end if;
  -- Drafts follow the room. A launch spends a place only in its session.
  -- Position still orders the entire room, including earlier results.
  select count(*) filter (where status='draft' or session_id=v_session),coalesce(max(position),0)+1
    into v_count,v_position from public.surveys where room_id=p_room_id;
  if v_count >= 50 then raise exception 'survey_limit_reached' using errcode='P0005'; end if;
  if p_options is null or (cardinality(p_options)>0 and coalesce(array_ndims(p_options),0) <> 1)
    or (p_kind='choice' and cardinality(p_options) not between 2 and 8)
    or (p_kind='rating' and cardinality(p_options) not in (5,10))
    or (p_kind='word_cloud' and cardinality(p_options)<>0) then
    raise exception 'invalid_survey_options';
  end if;
  if (p_kind='rating' and (p_scores is null or coalesce(array_ndims(p_scores),0)<>1 or cardinality(p_scores)<>cardinality(p_options)))
    or (p_kind<>'rating' and p_scores is not null)
    or (p_correct_position is not null and (p_kind<>'choice' or p_mode is distinct from 'single'
      or p_correct_position not between 1 and cardinality(p_options))) then
    raise exception 'invalid_survey_options';
  end if;
  select coalesce(array_agg(btrim(label) order by ordinal),'{}'::text[]) into v_options from unnest(p_options) with ordinality o(label,ordinal);
  if exists(select 1 from unnest(v_options) label where label is null or char_length(label) not between 1 and 80)
     or (select count(distinct label) from unnest(v_options) label) <> cardinality(v_options) then
    raise exception 'invalid_survey_options';
  end if;
  insert into public.surveys(room_id,question,mode,results_public,position,request_id,kind,rating_min_label,rating_max_label)
    values(p_room_id,btrim(p_question),p_mode,p_results_public,v_position,p_request_id,p_kind,
      nullif(btrim(p_rating_min_label),''),nullif(btrim(p_rating_max_label),'')) returning * into v_s;
  insert into public.survey_options(survey_id,position,label,score)
    select v_s.id,ordinal::integer,label,case when p_kind='rating' then p_scores[ordinal] else null end
    from unnest(v_options) with ordinality o(label,ordinal);
  update public.surveys set correct_option_id=(select id from public.survey_options
    where survey_id=v_s.id and position=p_correct_position) where id=v_s.id returning * into v_s;
  return v_s;
end; $$;

revoke all on function public.create_survey(uuid,text,text,boolean,text[],uuid,text,integer[],integer,text,text) from public, anon, authenticated;
grant execute on function public.create_survey(uuid,text,text,boolean,text[],uuid,text,integer[],integer,text,text) to service_role;

commit;
