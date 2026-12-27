begin;
set local lock_timeout = '5s';

-- The schedule can clear while the room and its sessions remain readable.
-- Existing rooms can still use their saved or original Prepare zone.
alter table public.rooms add column session_time_zone text;
alter table public.questions add column unpublished_email_reply boolean not null default false;

create index rooms_due_session_idx on public.rooms (workspace_id, starts_at)
  where schedule_auto_open and starts_at is not null;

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

-- The original room-wide columns are also the REST/MCP read contract.
create or replace view public.room_stats with (security_invoker = true) as
  select r.id as room_id,
    (select count(*) from public.participants p where p.room_id=r.id) as joined_total,
    (select count(*) from public.participants p where p.room_id=r.id and p.session_id=r.current_session_id
      and p.last_seen_at > now()-interval '5 minutes') as here_now,
    (select count(*) from public.questions q where q.room_id=r.id and q.status in ('approved','answered')) as question_count,
    (select count(*) from public.questions q where q.room_id=r.id and q.status='pending') as waiting_count,
    (select count(*) from public.questions q where q.room_id=r.id and q.status='answered') as answered_count,
    (select count(*) from public.participants p where p.room_id=r.id and p.session_id=r.current_session_id)
      as session_joined_total,
    (select count(*) from public.questions q where q.room_id=r.id and q.session_id=r.current_session_id
      and q.status in ('approved','answered')) as session_question_count,
    (select count(*) from public.questions q where q.room_id=r.id and q.session_id=r.current_session_id
      and q.status='pending') as session_waiting_count,
    (select count(*) from public.questions q where q.room_id=r.id and q.session_id=r.current_session_id
      and q.status='answered') as session_answered_count
  from public.rooms r;

-- A null selector is the existing room-wide API feed. Screen feeds page
-- within the current session, retaining the original Recent and Top keys.
create or replace function public.question_feed(
  p_room_id uuid,p_participant_id uuid default null,p_moderator boolean default false,
  p_sort text default 'top',p_after jsonb default null,p_limit integer default 50,p_view text default null
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if p_view is not null and (p_view not in ('active','queue','answered','ai_rejected','screen')
    or (p_view in ('queue','ai_rejected') and p_moderator is not true)) then raise exception 'invalid_question_view'; end if;
  if p_sort='recent' then
    return (with ranked as (
      select q.*,0 as bucket,0 as pin_order,0 as score,(extract(epoch from q.created_at at time zone 'UTC'))*-1 as time_order
      from public.questions q where q.room_id=p_room_id
        and (p_view is null or q.session_id=(select current_session_id from public.rooms where id=p_room_id))
        and (case p_view
        when 'answered' then q.status='answered'
        when 'queue' then q.status in ('approved','pending')
        when 'ai_rejected' then q.status='hidden' and q.moderation_source='ai'
        when 'active' then q.status='approved' or (q.participant_id=p_participant_id and (q.status='pending' or q.status='hidden' and q.moderation_source='ai'))
        else q.status in ('approved','answered') or (q.status='pending' and (p_moderator or q.participant_id=p_participant_id)) end)
    ), page as (
      select * from ranked where p_after is null or (time_order,id)>((p_after->>'time')::numeric,(p_after->>'id')::uuid)
      order by time_order,id limit least(greatest(p_limit,1),250)+1
    ) select coalesce(jsonb_agg(jsonb_build_object('id',id,'body',body,'answer_body',answer_body,'answered_at',answered_at,
      'marked_answered_at',case when status='answered' then marked_answered_at end,
      'status',status,'moderation_source',moderation_source,'pinned',pinned,'vote_count',vote_count,'created_at',created_at,
      'display_name',(select display_name from public.participants p where p.id=page.participant_id),
      'mine',coalesce(participant_id=p_participant_id,false),
      'voted',exists(select 1 from public.votes v where v.question_id=page.id and v.participant_id=p_participant_id),
      'participant_id',case when p_moderator then participant_id else null end,
      'cursor',jsonb_build_object('bucket',bucket,'pin',pin_order,'score',score,'time',time_order::text,'id',id)) order by time_order,id),'[]'::jsonb) from page);
  else
    -- A pre-migration Top cursor for a waiting row used negative time.
    -- Restart that page so it cannot replay a boundary in the reversed queue.
    if p_moderator and p_view='queue' and p_sort='top'
      and (p_after->>'bucket')::integer=0 and (p_after->>'time')::numeric<0 then
      p_after := null;
    end if;
    return (with ranked as (
      select q.*,case when p_sort='faq' then case q.status when 'answered' then 0 when 'approved' then 1 else 2 end
        else case q.status when 'pending' then 0 when 'approved' then 1 else 2 end end as bucket,
        case when p_sort='faq' or waiting_oldest then 0 when q.pinned then 0 else 1 end as pin_order,
        case when waiting_oldest then 0 else -q.vote_count end as score,
        (extract(epoch from q.created_at at time zone 'UTC'))*
          (case when q.status='pending' and not waiting_oldest then -1 else 1 end) as time_order
      from public.questions q
      cross join lateral (select coalesce(p_moderator and p_view='queue' and p_sort='top'
        and q.status='pending',false) as waiting_oldest) ordering
      where q.room_id=p_room_id
        and (p_view is null or q.session_id=(select current_session_id from public.rooms where id=p_room_id))
        and (case p_view
        when 'answered' then q.status='answered'
        when 'queue' then q.status in ('approved','pending')
        when 'ai_rejected' then q.status='hidden' and q.moderation_source='ai'
        when 'active' then q.status='approved' or (q.participant_id=p_participant_id and (q.status='pending' or q.status='hidden' and q.moderation_source='ai'))
        else q.status in ('approved','answered') or (q.status='pending' and (p_moderator or q.participant_id=p_participant_id)) end)
    ), page as (
      select * from ranked where p_after is null or (bucket,pin_order,score,time_order,id)>
        ((p_after->>'bucket')::integer,(p_after->>'pin')::integer,(p_after->>'score')::integer,(p_after->>'time')::numeric,(p_after->>'id')::uuid)
      order by bucket,pin_order,score,time_order,id limit least(greatest(p_limit,1),250)+1
    ) select coalesce(jsonb_agg(jsonb_build_object('id',id,'body',body,'answer_body',answer_body,'answered_at',answered_at,
      'marked_answered_at',case when status='answered' then marked_answered_at end,
      'status',status,'moderation_source',moderation_source,'pinned',pinned,'vote_count',vote_count,'created_at',created_at,
      'display_name',(select display_name from public.participants p where p.id=page.participant_id),
      'mine',coalesce(participant_id=p_participant_id,false),
      'voted',exists(select 1 from public.votes v where v.question_id=page.id and v.participant_id=p_participant_id),
      'participant_id',case when p_moderator then participant_id else null end,
      'cursor',jsonb_build_object('bucket',bucket,'pin',pin_order,'score',score,'time',time_order::text,'id',id))
      order by bucket,pin_order,score,time_order,id),'[]'::jsonb) from page);
  end if;
end; $$;

create or replace function public.console_question_page(p_room_id uuid,p_sort text,p_view text,p_after jsonb default null)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'snapshot',pg_current_snapshot()::text,
    'questions',public.question_feed(p_room_id,p_moderator=>true,p_sort=>p_sort,p_after=>p_after,p_view=>p_view),
    'rejectedCount',rejected.total,
    'roomRejectedCount',rejected.room_total,
    'rejected',case when rejected.total>0 then
      public.question_feed(p_room_id,p_moderator=>true,p_sort=>'recent',p_view=>'ai_rejected')
      else '[]'::jsonb end)
  from (select count(*) as room_total,
    count(*) filter (where session_id=(select current_session_id from public.rooms where id=p_room_id)) as total
    from public.questions where p_view='queue' and room_id=p_room_id and status='hidden' and moderation_source='ai') rejected;
$$;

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
      'next_auto_open_at',case when r.schedule_auto_open and not r.schedule_open_blocked
        and (r.purge_after is null or r.purge_after > greatest(r.starts_at,statement_timestamp())) then r.starts_at end,'here',0,'questionCount',0),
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
      'next_auto_open_at',case when r.schedule_auto_open and not r.schedule_open_blocked
        and (r.purge_after is null or r.purge_after > greatest(r.starts_at,statement_timestamp())) then r.starts_at end,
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
      'next_auto_open_at',case when r.schedule_auto_open and not r.schedule_open_blocked
        and (r.purge_after is null or r.purge_after > greatest(r.starts_at,statement_timestamp())) then r.starts_at end,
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
    'voted', coalesce((select jsonb_agg(v.question_id) from public.votes v
      join public.questions q on q.id = v.question_id
      where q.room_id = p.room_id and q.session_id=r.current_session_id and v.participant_id = p.id), '[]'::jsonb),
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
  left join public.participants p on p.room_id = r.id and p.token_hash = p_token_hash;
$$;

create or replace function public.participant_waiting_state(p_code text, p_token_hash text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'readAt', extract(epoch from statement_timestamp()) * 1000,
    'banExpiresAt', (
      select b.expires_at from public.participant_bans b
      where b.workspace_id = r.workspace_id and b.token_hash = p_token_hash and b.expires_at > now()
    ),
    'nameBlockedUntil', public.participant_name_block_expiry(r.workspace_id, p_token_hash),
    'questions', case when r.status = 'open' then coalesce((
      select jsonb_agg(jsonb_build_object('id', q.id, 'status', q.status) order by q.id)
      from public.questions q
      where q.room_id = r.id and q.session_id=r.current_session_id and q.participant_id = p.id
        and (q.status in ('pending', 'approved', 'answered') or (q.status = 'hidden' and q.moderation_source = 'ai'))
    ), '[]'::jsonb) end
  )
  from public.rooms r
  left join public.participants p on p.room_id = r.id and p.token_hash = p_token_hash
  where r.code = upper(p_code);
$$;

create or replace function public.zoom_host_panel(p_user_hash text,p_code text default null)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'room',jsonb_build_object('id',r.id,'code',r.code,'name',r.name,'status',r.status,
      'questionCount',(select count(*) from public.questions q where q.room_id=r.id and q.session_id=r.current_session_id)),
    'waitingCount',(select count(*) from public.questions q where q.room_id=r.id and q.session_id=r.current_session_id and q.status='pending'),
    'waiting',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'text',q.body,'byName',q.display_name,'createdAt',q.created_at)
      order by q.created_at,q.id) from (
        select q.id,q.body,q.created_at,p.display_name from public.questions q
          left join public.participants p on p.id=q.participant_id
          where q.room_id=r.id and q.session_id=r.current_session_id and q.status='pending' order by q.created_at,q.id limit 10
      ) q),'[]'::jsonb)
  ) from public.rooms r join public.workspaces w on w.id=r.workspace_id
    where w.kind='zoom' and w.zoom_user_hash=p_user_hash
      and ((p_code is null and r.status='open') or (p_code is not null and r.code=upper(p_code)))
    order by r.opened_at desc,r.id limit 1;
$$;

create or replace function public.close_room(p_room_id uuid,p_recipient_hash text)
returns public.close_emails language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_mail public.close_emails; v_now timestamptz;
begin
  select * into v_room from public.rooms where id=p_room_id for update;
  if not found then raise exception 'room_not_found'; end if;
  if v_room.status='prepared' then raise exception 'room_not_open' using errcode='P0002'; end if;
  if v_room.status='open' then
    v_now := clock_timestamp();
    update public.rooms set status='closed',closed_at=v_now,purge_after=v_now+interval '30 days'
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

create or replace function public.replace_close_email()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  -- Old callers can omit the stamp. Resolve it before comparing receipts.
  if new.session_id is null then
    select current_session_id into new.session_id from public.rooms where id=new.room_id;
  end if;
  delete from public.close_emails
    where room_id=new.room_id and (closed_at,session_id) is distinct from (new.closed_at,new.session_id);
  return new;
end; $$;

create or replace function public.scrub_unsent_close_email(p_room_id uuid)
returns void language sql security invoker set search_path = '' as $$
  with retained as (
    select e.id, coalesce((
      select jsonb_agg(entry.item || jsonb_build_object('session_id',e.session_id) order by entry.position)
      from jsonb_array_elements(e.questions) with ordinality as entry(item, position)
      where case when entry.item ? 'question_id' then exists (
        select 1 from public.questions q
          where q.id = (entry.item->>'question_id')::uuid and q.room_id = e.room_id
            and coalesce((entry.item->>'session_id')::uuid,q.session_id) = e.session_id
      ) else exists (
        -- Older receipts have neither a question nor a participant ID.
        select 1 from public.questions q where q.room_id = e.room_id and q.session_id = e.session_id
          and q.created_at = (entry.item->>'created_at')::timestamptz and q.body = entry.item->>'body'
      ) end
    ), '[]'::jsonb) as questions
    from public.close_emails e where e.room_id = p_room_id and e.status <> 'sent'
  )
  update public.close_emails e set questions = r.questions, snapshot_revision = e.snapshot_revision + 1
    from retained r where e.id = r.id and e.status <> 'sent' and e.questions is distinct from r.questions;
$$;

-- Existing pending receipts may have been captured by the room-wide stage 2
-- writer. Trim them using their own session; sent attachments are immutable.
-- Freeze the receipt-session association before any later carry-over.
do $$
begin
  perform public.scrub_unsent_close_email(room_id) from public.close_emails where status <> 'sent';
end;
$$;

create or replace function public.room_moderation_state(p_room_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('moderated',r.moderated,'moderation',r.moderation,
    'pendingCount',count(q.id)::integer,
    'pendingToken',pg_catalog.md5(coalesce(pg_catalog.string_agg(q.id::text,',' order by q.id),'')))
  from public.rooms r left join public.questions q on q.room_id=r.id and q.session_id=r.current_session_id and q.status='pending'
  where r.id=p_room_id group by r.id,r.moderated,r.moderation;
$$;

create or replace function public.set_room_moderation(
  p_room_id uuid,p_moderated boolean,p_pending_token text,
  p_moderation text default null,p_ai_allowance integer default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_state jsonb; v_moderation text;
begin
  v_moderation := coalesce(p_moderation,case when p_moderated then 'manual' else 'none' end);
  if v_moderation not in ('none','manual','ai')
    or p_moderated is distinct from (v_moderation <> 'none')
    or p_pending_token is null or p_pending_token !~ '^[0-9a-f]{32}$' then raise exception 'invalid_moderation_confirmation'; end if;
  if v_moderation='ai' and (p_ai_allowance is null or p_ai_allowance < 1) then raise exception 'invalid_limit'; end if;
  select * into v_room from public.rooms where id=p_room_id for update;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  if v_room.moderation=v_moderation then return jsonb_build_object('applied',true); end if;
  if v_moderation='none' then
    perform q.id from public.questions q where q.room_id=p_room_id and q.session_id=v_room.current_session_id and q.status='pending' order by q.id for update;
    v_state := public.room_moderation_state(p_room_id);
    if (v_state->>'pendingToken') is distinct from p_pending_token then
      return jsonb_build_object('applied',false,'confirmation',v_state);
    end if;
    update public.questions set status='approved',moderation_source='person'
      where room_id=p_room_id and session_id=v_room.current_session_id and status='pending';
  end if;
  update public.rooms set moderation=v_moderation,moderated=(v_moderation<>'none'),
    ai_question_allowance=case when v_moderation='ai' then p_ai_allowance else null end
    where id=p_room_id;
  return jsonb_build_object('applied',true);
end; $$;

create or replace function public.console_moderation_confirmation(p_workspace_id uuid,p_room_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select public.room_moderation_state(r.id) || eligible.snapshot
  from public.rooms r join public.workspaces w on w.id=r.workspace_id
  cross join lateral (
    select jsonb_build_object('aiCount',count(q.id)::integer,
      'aiToken',pg_catalog.md5(coalesce(pg_catalog.string_agg(q.id::text,',' order by q.id),''))) as snapshot
    from public.questions q
    where q.room_id=r.id and q.session_id=r.current_session_id and q.status='pending' and not q.moderator_decided
      and q.ai_decided_at is null and r.status<>'prepared'
  ) eligible
  where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization';
$$;

create or replace function public.set_console_moderation(
  p_workspace_id uuid,p_room_id uuid,p_moderation text,p_pending_token text,p_ai_allowance integer default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_state jsonb; v_result jsonb; v_batch timestamptz;
begin
  select r.* into v_room from public.rooms r join public.workspaces w on w.id=r.workspace_id
    where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization' for update of r;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  if p_moderation='ai' and v_room.moderation<>'ai' then
    perform q.id from public.questions q
      where q.room_id=p_room_id and q.session_id=v_room.current_session_id and q.status='pending' and not q.moderator_decided and q.ai_decided_at is null
      order by q.id for update;
    v_state := public.console_moderation_confirmation(p_workspace_id,p_room_id);
    if v_state->>'aiToken' is distinct from p_pending_token then
      return jsonb_build_object('applied',false,'confirmation',v_state);
    end if;
  end if;
  v_result := public.set_room_moderation(p_room_id,p_moderation<>'none',p_pending_token,p_moderation,p_ai_allowance);
  if not (v_result->>'applied')::boolean then
    return jsonb_build_object('applied',false,'confirmation',public.console_moderation_confirmation(p_workspace_id,p_room_id));
  end if;
  if p_moderation='ai' and v_room.moderation<>'ai' and (v_state->>'aiCount')::integer>0 then
    v_batch := clock_timestamp();
    update public.rooms set ai_review_batch=v_batch,ai_review_until=v_batch+interval '45 seconds' where id=p_room_id;
    -- Fence classifier responses that were started before this switch. Only a
    -- driver for this batch can apply a verdict after its reservation.
    update public.questions set ai_review_batch=v_batch,ai_review_finished=false,
      ai_usage_day=case when ai_dispatch_claim_id is not null then null else ai_usage_day end,
      ai_dispatch_claim_id=null,ai_dispatch_expires_at=null
      where room_id=p_room_id and session_id=v_room.current_session_id and status='pending' and not moderator_decided and ai_decided_at is null;
  end if;
  return v_result;
end; $$;

create or replace function public.room_ai_review_progress(p_room_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('batch',r.ai_review_batch,'total',count(q.id)::integer,
    'remaining',count(q.id) filter (where q.status='pending' and not q.moderator_decided
      and q.ai_decided_at is null and not q.ai_review_finished)::integer)
  from public.rooms r join public.questions q on q.room_id=r.id and q.session_id=r.current_session_id and q.ai_review_batch=r.ai_review_batch
  where r.id=p_room_id and r.moderation='ai'
  group by r.ai_review_batch
  having count(q.id) filter (where q.status='pending' and not q.moderator_decided
      and q.ai_decided_at is null and not q.ai_review_finished)>0;
$$;

create or replace function public.claim_question_moderation(
  p_room_id uuid,p_question_id uuid,p_skip_provider boolean,p_review_batch timestamptz
) returns table (claim_id uuid,status text) language plpgsql security invoker set search_path='' as $$
declare v_q public.questions; v_room public.rooms; v_back_review boolean;
begin
  select * into v_room from public.rooms where id=p_room_id for share;
  select * into v_q from public.questions where id=p_question_id and room_id=p_room_id for update;
  if not found then return; end if;
  v_back_review := p_review_batch is not null and p_review_batch is not distinct from v_q.ai_review_batch
    and p_review_batch is not distinct from v_room.ai_review_batch
    and not v_q.ai_review_finished and not v_q.moderator_decided;
  if v_q.session_id is distinct from v_room.current_session_id
    or (v_q.ai_review_batch is not null and not v_back_review)
    or (v_room.status<>'open' and not (v_back_review and v_room.status='closed'))
    or v_room.moderation<>'ai' or v_q.status<>'pending'
    or v_q.moderation_source<>'ai' or v_q.ai_usage_day is null
    or v_q.ai_decided_at is not null or v_q.ai_dispatch_expires_at>clock_timestamp() then
    return query select null::uuid,v_q.status::text;
    return;
  end if;

  if p_skip_provider is true then
    v_q := public.finish_ai_moderation_claim(p_room_id,p_question_id,v_q.ai_dispatch_claim_id);
  elsif public.reserve_ai_dispatch('question',(clock_timestamp() at time zone 'UTC')::date) then
    update public.questions set ai_dispatch_claim_id=gen_random_uuid(),
      ai_dispatch_expires_at=clock_timestamp()+interval '30 seconds'
      where id=p_question_id returning * into v_q;
    return query select v_q.ai_dispatch_claim_id,v_q.status::text;
    return;
  else
    v_q := public.finish_ai_moderation_claim(p_room_id,p_question_id,v_q.ai_dispatch_claim_id);
  end if;
  return query select null::uuid,v_q.status::text;
end; $$;

create or replace function public.finish_ai_moderation_claim(
  p_room_id uuid, p_question_id uuid, p_claim_id uuid, p_status text default null,
  p_model text default null, p_probability numeric default null
) returns public.questions language plpgsql security invoker set search_path = '' as $$
declare v_q public.questions; v_room public.rooms;
begin
  if (p_status is not null and p_status not in ('pending', 'approved', 'hidden'))
    or (p_probability is not null and (p_probability < 0 or p_probability > 1)) then
    raise exception 'invalid_ai_verdict';
  end if;
  select * into v_room from public.rooms where id = p_room_id for share;
  select * into v_q from public.questions where id = p_question_id and room_id = p_room_id for update;
  if not found then raise exception 'question_not_moderatable' using errcode = 'P0002'; end if;
  if v_q.ai_dispatch_claim_id is distinct from p_claim_id or v_q.ai_decided_at is not null then return v_q; end if;

  if p_status is null then
    if v_q.ai_usage_day is not null then
      update public.ai_moderation_usage set count = greatest(count - 1, 0)
        where workspace_id = v_room.workspace_id and day = v_q.ai_usage_day;
      update public.questions set moderation_source = 'person', ai_usage_day = null,
        ai_dispatch_claim_id = null, ai_dispatch_expires_at = null
        where id = p_question_id returning * into v_q;
    end if;
    return v_q;
  end if;

  if v_q.ai_usage_day is null then raise exception 'question_not_moderatable' using errcode = 'P0002'; end if;
  update public.questions set
    status = case when status = 'pending' and moderation_source = 'ai' and v_q.session_id=v_room.current_session_id
      and v_room.moderation = 'ai' then p_status else status end,
    pinned = case when status = 'pending' and moderation_source = 'ai' and v_q.session_id=v_room.current_session_id
      and v_room.moderation = 'ai' and p_status <> 'approved' then false else pinned end,
    ai_model = nullif(p_model, ''), ai_probability = p_probability, ai_decided_at = now(),
    ai_dispatch_claim_id = null, ai_dispatch_expires_at = null
    where id = p_question_id returning * into v_q;
  return v_q;
end; $$;

create or replace function public.change_console_question(
  p_workspace_id uuid,p_room_id uuid,p_question_id uuid,p_decision text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_previous public.questions; v_from text; v_to text; v_token uuid := gen_random_uuid();
begin
  case p_decision
    when 'approve' then v_from := 'pending'; v_to := 'approved';
    when 'reject' then v_from := 'pending'; v_to := 'hidden';
    when 'recover' then v_from := 'hidden'; v_to := 'approved';
    else raise exception 'invalid_console_decision' using errcode='22023';
  end case;
  perform 1 from public.rooms r join public.workspaces w on w.id=r.workspace_id
    where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization' for share of r;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  select * into v_previous from public.questions where id=p_question_id and room_id=p_room_id
    and session_id=(select current_session_id from public.rooms where id=p_room_id)
    and status=v_from and (v_from<>'hidden' or moderation_source='ai') for update;
  if not found then return null; end if;
  perform public.set_question_status(p_question_id,p_room_id,array[v_from],v_to);
  update public.questions set
    moderation_undo=jsonb_build_object('token',v_token,'from',v_from,'to',v_to,
      'source',v_previous.moderation_source,'pinned',v_previous.pinned,'priorDecided',v_previous.moderator_decided,
      'issuedAt',clock_timestamp()),
    ai_dispatch_claim_id=null,ai_dispatch_expires_at=null
    where id=p_question_id;
  return jsonb_build_object('token',v_token,'transaction',pg_current_xact_id()::text);
end; $$;

create or replace function public.undo_console_question(
  p_workspace_id uuid,p_room_id uuid,p_question_id uuid,p_token uuid
) returns text language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.rooms r join public.workspaces w on w.id=r.workspace_id
    where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization' for share of r;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  update public.questions set status=moderation_undo->>'from',
    pinned=(moderation_undo->>'pinned')::boolean,
    moderation_source=moderation_undo->>'source',
    moderator_decided=(moderation_undo->>'priorDecided')::boolean,
    moderation_undo=null
    where id=p_question_id and room_id=p_room_id
      and session_id=(select current_session_id from public.rooms where id=p_room_id) and moderation_undo->>'token'=p_token::text
      and (moderation_undo->>'issuedAt')::timestamptz > clock_timestamp()-interval '30 seconds'
      and status=moderation_undo->>'to' and moderation_source='person';
  if not found then return null; end if;
  return pg_current_xact_id()::text;
end; $$;

create or replace function public.undo_presenter_question(
  p_workspace_id uuid,p_room_id uuid,p_question_id uuid,p_action text,p_was_pinned boolean
)
returns boolean language plpgsql security invoker set search_path='' as $$
declare v_from text; v_to text;
begin
  case p_action
    when 'markAnswered' then v_from := 'answered'; v_to := 'approved';
    when 'markUnanswered' then v_from := 'approved'; v_to := 'answered';
    when 'sendBack' then v_from := 'pending'; v_to := 'approved';
    else raise exception 'invalid_presenter_action' using errcode='22023';
  end case;
  perform 1 from public.rooms r join public.workspaces w on w.id=r.workspace_id
    where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization'
    for share of r;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;

  update public.questions set status=v_to,
    pinned=(v_to='approved' and coalesce(p_was_pinned,false)),
    moderator_decided=case when p_action='sendBack'
      then coalesce((moderation_undo->>'priorDecided')::boolean,moderator_decided)
      else moderator_decided end
    where id=p_question_id and room_id=p_room_id and status=v_from
      and session_id=(select current_session_id from public.rooms where id=p_room_id);
  return found;
end; $$;

create or replace function public.change_presenter_status(
  p_question_id uuid,p_room_id uuid,p_from text[],p_to text
) returns void language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.rooms where id=p_room_id for share;
  perform 1 from public.questions where id=p_question_id and room_id=p_room_id
    and session_id=(select current_session_id from public.rooms where id=p_room_id) for update;
  if not found then raise exception 'question_not_moderatable' using errcode='P0002'; end if;
  perform public.set_question_status(p_question_id,p_room_id,p_from,p_to);
  update public.questions set moderation_undo=coalesce(moderation_undo,'{}'::jsonb)
    || jsonb_build_object('issuedAt',clock_timestamp())
    where id=p_question_id and room_id=p_room_id;
end; $$;

create or replace function public.set_question_pinned(p_room_id uuid,p_question_id uuid,p_pinned boolean)
returns public.questions language plpgsql security invoker set search_path = '' as $$
declare v_q public.questions;
begin
  perform 1 from public.rooms where id=p_room_id for share;
  update public.questions set pinned=p_pinned
    where id=p_question_id and room_id=p_room_id and status='approved'
      and session_id=(select current_session_id from public.rooms where id=p_room_id) returning * into v_q;
  if not found then raise exception 'question_not_moderatable' using errcode='P0002'; end if;
  return v_q;
end; $$;

create or replace function public.set_vote(p_question_id uuid,p_participant_id uuid,p_voted boolean)
returns table(votes integer,voted boolean) language plpgsql security invoker set search_path = '' as $$
declare v_room uuid; v_p public.participants; v_q public.questions; v_changed integer;
begin
  if p_voted is null then raise exception 'invalid_vote'; end if;
  select room_id into v_room from public.questions where id=p_question_id;
  v_p := public.lock_participant(v_room,p_participant_id);
  select * into v_q from public.questions
    where id=p_question_id and room_id=v_room and session_id=v_p.session_id
      and (status='approved' or (status='pending' and participant_id=p_participant_id)) for update;
  if not found then raise exception 'question_not_in_room' using errcode='P0002'; end if;
  if p_voted then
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

create or replace function public.room_surveys_for_session(p_room_id uuid,p_session_id uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if not exists(select 1 from public.rooms where id=p_room_id) then
    raise exception 'room_not_found' using errcode='PT404';
  end if;
  return jsonb_build_object('surveys', (
    select coalesce(jsonb_agg(
      jsonb_build_object('id',s.id,'question',s.question,'mode',s.mode,'kind',s.kind,
        'correctOptionId',s.correct_option_id,'ratingMinLabel',s.rating_min_label,'ratingMaxLabel',s.rating_max_label,
        'launchedAt',s.launched_at,'closedAt',s.closed_at,'status',s.status,'position',s.position,'resultsPublic',s.results_public,'sessionId',s.session_id)
      || public.survey_results(s.id,p_room_id)
      || case when s.kind='word_cloud' then jsonb_build_object('submissions', (
        select coalesce(jsonb_agg(
          jsonb_build_object('participantId',a.participant_id,'text',a.body,'status',a.status)
          order by a.created_at,a.participant_id),'[]'::jsonb)
        from public.survey_text_answers a where a.survey_id=s.id
      )) else '{}'::jsonb end
      order by s.position,s.id),'[]'::jsonb)
    from public.surveys s where s.room_id=p_room_id and (p_session_id is null or s.session_id=p_session_id)
  ));
end; $$;

create or replace function public.room_surveys(p_room_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select public.room_surveys_for_session(p_room_id,null);
$$;

create or replace function public.room_report(p_room_id uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_participants bigint; v_engaged bigint;
begin
  if not exists(select 1 from public.rooms where id=p_room_id) then raise exception 'room_not_found' using errcode='PT404'; end if;
  select count(*) into v_participants from public.participants where room_id=p_room_id;
  select count(*) into v_engaged from (
    select q.participant_id from public.questions q join public.participants p on p.id=q.participant_id and p.room_id=p_room_id where q.room_id=p_room_id
    union select v.participant_id from public.votes v join public.questions q on q.id=v.question_id
      join public.participants p on p.id=v.participant_id and p.room_id=p_room_id where q.room_id=p_room_id
    union select a.participant_id from public.survey_answers a where a.room_id=p_room_id
    union select a.participant_id from public.survey_text_answers a where a.room_id=p_room_id
  ) engaged;
  return jsonb_build_object(
    'participants',v_participants,'engaged',v_engaged,
    'engagedPercent',case when v_participants=0 then null else 100.0*v_engaged/v_participants end,
    'questions',(select jsonb_build_object('approved',count(*) filter(where status='approved'),
      'answered',count(*) filter(where status='answered'),'waiting',count(*) filter(where status='pending'),
      'hidden',count(*) filter(where status='hidden')) from public.questions where room_id=p_room_id),
    'upvotes',(select coalesce(sum(vote_count),0) from public.questions where room_id=p_room_id and status <> 'hidden'),
    'askers',(select count(distinct q.participant_id) from public.questions q join public.participants p on p.id=q.participant_id and p.room_id=p_room_id where q.room_id=p_room_id),
    'votingNow',(select count(distinct v.participant_id) from public.votes v join public.questions q on q.id=v.question_id
      join public.participants p on p.id=v.participant_id and p.room_id=p_room_id where q.room_id=p_room_id)
  ) || public.room_surveys_for_session(p_room_id,null);
end; $$;

create or replace function public.save_question_answer(
  p_room_id uuid,p_question_id uuid,p_answer text,p_mark_answered boolean default false
) returns public.questions language plpgsql security invoker set search_path='' as $$
declare v_q public.questions; v_room public.rooms; v_answer text := nullif(pg_catalog.btrim(p_answer),'');
begin
  if v_answer is not null and char_length(v_answer)>1000 then
    raise exception 'answer_too_long' using errcode='22001';
  end if;
  select * into v_room from public.rooms where id=p_room_id for update;
  if not found then raise exception 'question_not_moderatable' using errcode='P0002'; end if;
  select * into v_q from public.questions where id=p_question_id and room_id=p_room_id for update;
  if not found or v_q.status='hidden' then
    raise exception 'question_not_moderatable' using errcode='P0002';
  end if;
  -- A followed question that ended its session waiting can receive a private
  -- written reply without making the question public or marking it answered.
  if v_q.status='pending' and (p_mark_answered is not false or v_q.session_id=v_room.current_session_id
    or not v_room.answers_by_email or not exists (
      select 1 from public.email_waiting_questions e where e.room_id=p_room_id and e.question_id=p_question_id
    )) then
    raise exception 'question_not_commentable' using errcode='P0002';
  end if;
  update public.questions set
    answer_body=v_answer,
    answered_at=case when v_answer is null then null else clock_timestamp() end,
    unpublished_email_reply=(status='pending' and v_answer is not null),
    marked_answered_at=case when p_mark_answered and status<>'answered' then clock_timestamp()
      else marked_answered_at end,
    status=case when p_mark_answered then 'answered' else status end,
    pinned=case when p_mark_answered then false else pinned end,
    moderator_decided=case when p_mark_answered then true else moderator_decided end
    where id=p_question_id returning * into v_q;
  return v_q;
end; $$;

create or replace function public.outstanding_answer_questions(p_workspace_id uuid,p_room_id uuid,p_now timestamptz)
returns table(question_id uuid,clerk_user_id text,ready boolean)
language sql stable security invoker set search_path='' as $$
  select q.id,f.clerk_user_id,
    coalesce((q.moderation_undo->>'issuedAt')::timestamptz <= p_now-interval '8 seconds',true) as ready
  from public.questions q
  join public.rooms r on r.id=q.room_id and r.workspace_id=p_workspace_id
  join public.answer_follows f on f.participant_id=q.participant_id and f.room_id=q.room_id
  join public.participants p on p.id=f.participant_id and p.room_id=f.room_id
  where q.room_id=p_room_id
    and (q.status in ('approved','answered') or (q.status='pending' and q.unpublished_email_reply))
    and q.answer_body ~ '[^[:space:]\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]'
    and not exists (select 1 from public.participant_bans b where b.workspace_id=p_workspace_id
      and b.token_hash=p.token_hash and b.expires_at>p_now)
    and not exists (select 1 from public.answer_send_questions l
      join public.answer_sends s on s.id=l.send_id where l.question_id=q.id
        and (s.result in ('accepted','inactive') or
          (s.result='reserved' and s.started_at>public.answer_lease_cutoff(p_now))))
$$;

create or replace function public.prepare_answer_send(
  p_workspace_id uuid,p_room_id uuid,p_reserve boolean,p_demo_code text default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_now timestamptz;
  v_cutoff timestamptz;
  v_output jsonb;
begin
  if p_reserve then
    perform 1 from public.rooms where id=p_room_id and workspace_id=p_workspace_id for update;
    if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  end if;
  if not exists (select 1 from public.rooms r join public.workspaces w on w.id=r.workspace_id
      where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization'
        and r.answers_by_email and r.code is distinct from p_demo_code
        and not exists (select 1 from public.demo_room_resets d where d.room_id=r.id)) then
    return null;
  end if;

  v_now := clock_timestamp();
  -- Allow headroom above the 20s inline dispatch deadline for recording results.
  v_cutoff := public.answer_lease_cutoff(v_now);
  if p_reserve then
    with expired as (
      update public.answer_sends set result='expired'
        where room_id=p_room_id and kind='answers' and result='reserved' and started_at<=v_cutoff
        returning id
    )
    delete from public.answer_send_questions l using expired e where l.send_id=e.id;
  end if;

  with ready as materialized (
    select q.id,q.created_at,q.status,q.body,f.clerk_user_id,a.group_id,
      (q.session_id<>r.current_session_id) as earlier,
      case when q.answer_body ~ '[^[:space:]]' then q.answer_body end as comment
    from public.ready_answer_questions(p_workspace_id,p_room_id,v_now) f
    join public.questions q on q.id=f.question_id
    join public.rooms r on r.id=q.room_id
    join public.answer_follows a on a.participant_id=q.participant_id and a.room_id=q.room_id
  ), recipients as materialized (
    select clerk_user_id,gen_random_uuid() as id from ready where p_reserve group by clerk_user_id
  ), attempts as (
    insert into public.answer_sends(id,room_id,started_at)
      select id,p_room_id,v_now from recipients returning id
  ), reserved as (
    insert into public.answer_send_questions(question_id,send_id)
      select q.id,a.id from ready q join recipients r using(clerk_user_id)
      join attempts a on a.id=r.id returning question_id,send_id
  ), messages as (
    select l.send_id as id,q.clerk_user_id as account,q.group_id,
      jsonb_agg(jsonb_build_object('id',q.id,'question',q.body,'comment',q.comment,'status',q.status,'earlier',q.earlier)
        order by q.created_at,q.id) as questions
    from reserved l join ready q on q.id=l.question_id group by l.send_id,q.clerk_user_id,q.group_id
  )
  select jsonb_build_object('answers',count(*),'people',count(distinct clerk_user_id),
    'markOnly',count(*) filter (where comment is null))
    || case when p_reserve then jsonb_build_object(
      'messages',coalesce((select jsonb_agg(m) from messages m),'[]'::jsonb),
      'room',(select jsonb_build_object('name',name,'code',code) from public.rooms where id=p_room_id),
      'answered',(select count(*) from public.questions where room_id=p_room_id and status='answered'),
      'answeredEarlier',exists(select 1 from public.questions q join public.rooms r on r.id=q.room_id
        where q.room_id=p_room_id and q.status='answered' and q.session_id<>r.current_session_id))
      else '{}'::jsonb end
    into v_output from ready;
  return v_output;
end; $$;

-- The public caller supplies the room code and, if present, its visitor
-- hash for the ban check. The member route passes only its verified workspace.
-- Count-only reads use limit zero and never materialize the question page.
create function public.earlier_question_page(
  p_code text,p_workspace_id uuid default null,p_moderator boolean default false,
  p_token_hash text default null,p_after jsonb default null,p_limit integer default 50
) returns jsonb language sql stable security invoker set search_path='' as $$
  with room as (
    select id,workspace_id,current_session_id from public.rooms r
    where r.code=upper(p_code) and r.status<>'prepared' and r.current_session_id is not null
      and (p_workspace_id is null or r.workspace_id=p_workspace_id)
      and (p_workspace_id is not null or not exists (
        select 1 from public.participant_bans b where b.workspace_id=r.workspace_id
          and b.token_hash=p_token_hash and b.expires_at>now()
      ))
  ), eligible as not materialized (
    select q.* from public.questions q join room r on r.id=q.room_id
    where q.session_id<>r.current_session_id
      and (q.status in ('approved','answered') or (q.status='pending' and p_moderator and p_workspace_id is not null))
  ), page as (
    select q.*,s.started_at from eligible q join public.room_sessions s on s.room_id=q.room_id and s.id=q.session_id
    where p_after is null or (s.started_at,s.id,q.created_at,q.id) <
      ((p_after->>'sessionStartedAt')::timestamptz,(p_after->>'sessionId')::uuid,
        (p_after->>'createdAt')::timestamptz,(p_after->>'id')::uuid)
    order by s.started_at desc,s.id desc,q.created_at desc,q.id desc
    limit case when p_limit=0 then 0 else least(greatest(p_limit,1),250)+1 end
  ), groups as (
    select q.session_id,count(*) as total,count(*) filter (where q.status='answered') as answered
    from eligible q where q.session_id in (select session_id from page) group by q.session_id
  )
  select jsonb_build_object(
    'count',(select count(*) from eligible),
    'questions',coalesce((select jsonb_agg(jsonb_build_object(
      'id',q.id,'body',q.body,'status',q.status,'vote_count',q.vote_count,'created_at',q.created_at,
      'display_name',p.display_name,'answer_body',q.answer_body,
      'marked_answered_at',case when q.status='answered' then q.marked_answered_at end,
      'sessionId',q.session_id,'sessionStartedAt',q.started_at,'sessionCount',g.total,'sessionAnswered',g.answered
    ) order by q.started_at desc,q.session_id desc,q.created_at desc,q.id desc)
    from page q join groups g on g.session_id=q.session_id
    left join public.participants p on p.room_id=q.room_id and p.id=q.participant_id),'[]'::jsonb)
  ) from room;
$$;

-- Reports use the retained admissions to the closed session. Ask and vote
-- timestamps distinguish activity this session from the votes carried with a row.
create function public.room_session_report(p_workspace_id uuid,p_room_id uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_session public.room_sessions; v_participants bigint; v_engaged bigint; v_askers bigint; v_voters bigint;
begin
  select s.* into v_session from public.rooms r join public.room_sessions s on s.id=r.current_session_id and s.room_id=r.id
    where r.id=p_room_id and r.workspace_id=p_workspace_id and r.status='closed';
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;

  with admitted as (
    select id from public.participants where room_id=p_room_id and session_id=v_session.id
  ), activities as (
    select q.participant_id,'ask' as kind from public.questions q
      where q.room_id=p_room_id and q.session_id=v_session.id and q.created_at>=v_session.started_at
    union all select v.participant_id,'vote' from public.votes v join public.questions q on q.id=v.question_id
      where q.room_id=p_room_id and q.session_id=v_session.id and v.created_at>=v_session.started_at
    union all select a.participant_id,'survey' from public.survey_answers a join public.surveys s on s.id=a.survey_id
      where a.room_id=p_room_id and s.session_id=v_session.id
    union all select a.participant_id,'survey' from public.survey_text_answers a join public.surveys s on s.id=a.survey_id
      where a.room_id=p_room_id and s.session_id=v_session.id
  )
  select (select count(*) from admitted),count(distinct a.participant_id),
    count(distinct a.participant_id) filter (where a.kind='ask'),
    count(distinct a.participant_id) filter (where a.kind='vote')
    into v_participants,v_engaged,v_askers,v_voters from activities a join admitted p on p.id=a.participant_id;

  return jsonb_build_object(
    'participants',v_participants,'engaged',v_engaged,
    'engagedPercent',case when v_participants=0 then null else 100.0*v_engaged/v_participants end,
    'questions',(select jsonb_build_object('approved',count(*) filter (where status='approved'),
      'answered',count(*) filter (where status='answered'),'waiting',count(*) filter (where status='pending'),
      'hidden',count(*) filter (where status='hidden')) from public.questions where room_id=p_room_id and session_id=v_session.id),
    'upvotes',(select coalesce(sum(vote_count),0) from public.questions
      where room_id=p_room_id and session_id=v_session.id and status<>'hidden'),
    'askers',v_askers,'votingNow',v_voters
  ) || public.room_surveys_for_session(p_room_id,v_session.id);
end; $$;

-- List visits resolve all due rooms before taking their paged read. Opening
-- in scheduled order gives older occurrences the available room slots first.
create function public.open_due_workspace_rooms(
  p_workspace_id uuid,p_demo_code text,p_open_limit integer,p_participant_cap integer,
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
      p_open_limit,p_participant_cap,p_branding,p_ai_allowance);
  end loop;
end; $$;

revoke all on function public.earlier_question_page(text,uuid,boolean,text,jsonb,integer),
  public.room_surveys_for_session(uuid,uuid),public.room_session_report(uuid,uuid),
  public.open_due_workspace_rooms(uuid,text,integer,integer,boolean,integer) from public,anon,authenticated;
grant execute on function public.earlier_question_page(text,uuid,boolean,text,jsonb,integer),
  public.room_surveys_for_session(uuid,uuid),public.room_session_report(uuid,uuid),
  public.open_due_workspace_rooms(uuid,text,integer,integer,boolean,integer) to service_role;

commit;
