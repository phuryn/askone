-- Phase 014, stage 2b (owner, 2026-12-07): an organization's colour scheme, saved whatever its plan and applied
-- only to rooms stamped with branding_enabled.
--
-- workspace_brand holds one row per organization workspace: the scheme ('askone' means AskOne's own tokens),
-- the colour for 'custom', when it was saved, and when an admin dismissed the free plan's banner (D4: for the
-- whole organization; no Clerk user id is stored, AGENTS.md § 1.1). The presets' colours live in code
-- (src/lib/brand-scale.ts): the table stores the choice, never computed tokens.
--
-- save_workspace_brand upserts the choice and re-stamps the organization's open and prepared rooms with the
-- saver's current `branding` entitlement (D2: saving applies at once; a Free save leaves rooms on AskOne's
-- look, which is also how a downgrade reaches rooms opened on Premium). Closed rooms are never re-stamped.
-- dismiss_brand_banner records the dismissal. Both lock the workspace row, as room writes do.
--
-- public_room_snapshot returns 'brand' {scheme, color} only when the room is stamped and the scheme is not
-- 'askone'. The demo room is never branded (enforced in src/lib/rooms.ts, which knows its code).

create table if not exists public.workspace_brand (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  scheme text not null default 'askone' check (scheme in ('askone','lake','lagoon','grape','custom')),
  color text check (color ~ '^#[0-9A-F]{6}$'),
  saved_at timestamptz,
  banner_dismissed_at timestamptz,
  constraint workspace_brand_custom_colour check ((scheme = 'custom') = (color is not null))
);
alter table public.workspace_brand enable row level security;
revoke all on table public.workspace_brand from public, anon, authenticated;
grant all on table public.workspace_brand to service_role;

create or replace function public.save_workspace_brand(
  p_workspace_id uuid,p_scheme text,p_color text,p_branding boolean
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_restamped integer;
begin
  if p_scheme is null or p_scheme not in ('askone','lake','lagoon','grape','custom')
    or ((p_scheme = 'custom') is distinct from (p_color is not null))
    or (p_color is not null and p_color !~ '^#[0-9A-F]{6}$')
    or p_branding is null then raise exception 'invalid_brand'; end if;
  perform 1 from public.workspaces where id=p_workspace_id and kind='organization' for update;
  if not found then raise exception 'workspace_not_found' using errcode='PT404'; end if;
  insert into public.workspace_brand(workspace_id,scheme,color,saved_at)
    values(p_workspace_id,p_scheme,p_color,pg_catalog.now())
    on conflict(workspace_id) do update set scheme=excluded.scheme,color=excluded.color,saved_at=excluded.saved_at;
  update public.rooms set branding_enabled=p_branding
    where workspace_id=p_workspace_id and status in ('open','prepared') and branding_enabled is distinct from p_branding;
  get diagnostics v_restamped = row_count;
  return jsonb_build_object('restamped',v_restamped);
end; $$;

create or replace function public.dismiss_brand_banner(p_workspace_id uuid)
returns void language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.workspaces where id=p_workspace_id and kind='organization' for update;
  if not found then raise exception 'workspace_not_found' using errcode='PT404'; end if;
  insert into public.workspace_brand(workspace_id,banner_dismissed_at) values(p_workspace_id,pg_catalog.now())
    on conflict(workspace_id) do update set banner_dismissed_at=coalesce(public.workspace_brand.banner_dismissed_at,excluded.banner_dismissed_at);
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
      'brand',case when r.branding_enabled then (select jsonb_build_object('scheme',b.scheme,'color',b.color)
        from public.workspace_brand b where b.workspace_id=r.workspace_id and b.scheme<>'askone') else null end,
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
      'brand',case when r.branding_enabled then (select jsonb_build_object('scheme',b.scheme,'color',b.color)
        from public.workspace_brand b where b.workspace_id=r.workspace_id and b.scheme<>'askone') else null end,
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

revoke all on function public.save_workspace_brand(uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.save_workspace_brand(uuid,text,text,boolean) to service_role;
revoke all on function public.dismiss_brand_banner(uuid) from public,anon,authenticated;
grant execute on function public.dismiss_brand_banner(uuid) to service_role;
