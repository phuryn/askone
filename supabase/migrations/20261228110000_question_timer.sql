begin;
set local lock_timeout = '5s';

-- Absence means idle. A deadline needs no ticking writer. Deciding a round
-- deletes it and its votes, even if another round starts on the same question.
create table if not exists public.question_timers (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  question_id uuid not null unique references public.questions(id) on delete cascade,
  round_id uuid not null default gen_random_uuid(),
  started_minutes integer not null check (started_minutes in (3,5,8,10)),
  ends_at timestamptz not null check (isfinite(ends_at)),
  unique (room_id,round_id)
);
create table if not exists public.question_timer_votes (
  room_id uuid not null,
  round_id uuid not null,
  participant_id uuid not null,
  keep_going boolean not null,
  primary key (room_id,participant_id),
  foreign key (room_id,round_id) references public.question_timers(room_id,round_id) on delete cascade,
  foreign key (participant_id,room_id) references public.participants(id,room_id) on delete cascade
);
create index if not exists question_timer_votes_participant_idx on public.question_timer_votes(participant_id);
alter table public.question_timers enable row level security;
alter table public.question_timer_votes enable row level security;
revoke all on table public.question_timers,public.question_timer_votes from public,anon,authenticated;
grant select,insert,update,delete on table public.question_timers,public.question_timer_votes to service_role;

-- Also enforce room ownership and eligibility on direct inserts. Take the
-- room before the question, as in the RPC. A ban can lock the question alone.
create or replace function public.check_question_timer()
returns trigger language plpgsql security invoker set search_path='' as $$
declare v_session uuid;
begin
  select current_session_id into v_session from public.rooms
    where id=new.room_id and status='open' and question_minutes is not null for share;
  perform 1 from public.questions
    where id=new.question_id and room_id=new.room_id and session_id=v_session and status='approved' for share;
  if not found then raise exception 'invalid_timer_question' using errcode='23514'; end if;
  return new;
end; $$;

create or replace trigger check_question_timer
  before insert or update of question_id,room_id on public.question_timers
  for each row execute function public.check_question_timer();

-- Clear at the source of the change, including API, bans, Undo and automatic
-- rollover. The room trigger sees the final session set by record_room_session.
-- Neither pin changes nor changes between enabled lengths affect this round.
create or replace function public.clear_question_timer()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if tg_table_name='rooms' then
    delete from public.question_timers where room_id=old.id;
  else
    delete from public.question_timers where room_id=old.room_id and question_id=old.id;
  end if;
  return null;
end; $$;

create or replace trigger clear_room_timer after update on public.rooms
  for each row when (old.question_minutes is not null and
    (new.status<>'open' or new.question_minutes is null or new.current_session_id is distinct from old.current_session_id))
  execute function public.clear_question_timer();
create or replace trigger clear_question_timer after update of room_id,session_id,status on public.questions
  for each row when (old.status='approved' and
    (new.status<>'approved' or new.session_id<>old.session_id or new.room_id<>old.room_id))
  execute function public.clear_question_timer();

-- Reuse the token, prior state and transaction snapshot that console Undo
-- already checks. Restoring an answer never resurrects its timer.
create or replace function public.change_console_question(
  p_workspace_id uuid,p_room_id uuid,p_question_id uuid,p_decision text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_previous public.questions; v_from text; v_to text; v_token uuid := gen_random_uuid();
begin
  case p_decision
    when 'answer' then v_from := 'approved'; v_to := 'answered';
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

create or replace function public.change_question_timer(
  p_workspace_id uuid,p_room_id uuid,p_session_id uuid,p_question_id uuid,p_action text,
  p_round_id uuid default null,p_minutes integer default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_room public.rooms;
  v_q public.questions;
  v_timer public.question_timers;
  v_minutes integer;
  v_now timestamptz;
begin
  select r.* into v_room from public.rooms r
    where r.id=p_room_id and r.workspace_id=p_workspace_id
      and exists (select 1 from public.workspaces w where w.id=r.workspace_id and w.kind='organization')
    for update;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  select * into v_q from public.questions where id=p_question_id and room_id=p_room_id for update;
  if not found then raise exception 'question_not_found' using errcode='PT404'; end if;
  -- Carry-over preserves question IDs. Even Start must name the session shown.
  if v_room.status<>'open' or v_room.question_minutes is null or v_q.status<>'approved'
    or v_room.current_session_id is distinct from p_session_id or v_q.session_id<>v_room.current_session_id then
    raise exception 'timer_unavailable' using errcode='PT409';
  end if;
  select * into v_timer from public.question_timers where room_id=p_room_id for update;
  v_now := clock_timestamp();
  if p_action='start' then
    if v_timer.room_id is not null or p_round_id is not null then
      raise exception 'timer_changed' using errcode='PT409';
    end if;
    v_minutes := coalesce(p_minutes,v_room.question_minutes);
    if v_minutes not in (3,5,8,10) then raise exception 'invalid_minutes' using errcode='PT400'; end if;
    insert into public.question_timers(room_id,question_id,started_minutes,ends_at)
      values(p_room_id,p_question_id,v_minutes,v_now+make_interval(mins=>v_minutes));
  else
    if p_action is null or p_action not in ('addMinute','stop','markAnswered','keepGoing','moveOn')
      or p_minutes is not null then raise exception 'invalid_timer_action' using errcode='PT400'; end if;
    if v_timer.question_id is distinct from p_question_id or v_timer.round_id is distinct from p_round_id
      or (v_timer.ends_at<=v_now) <> (p_action in ('keepGoing','moveOn')) then
      raise exception 'timer_changed' using errcode='PT409';
    end if;
    if p_action='addMinute' then
      update public.question_timers set ends_at=ends_at+interval '1 minute' where room_id=p_room_id;
    elsif p_action in ('moveOn','markAnswered') then
      -- The status trigger clears this round in the same transaction.
      return public.change_console_question(p_workspace_id,p_room_id,p_question_id,'answer');
    else
      delete from public.question_timers where room_id=p_room_id;
      if p_action='keepGoing' then
        v_minutes := (v_timer.started_minutes+1)/2;
        insert into public.question_timers(room_id,question_id,started_minutes,ends_at)
          values(p_room_id,p_question_id,v_timer.started_minutes,v_now+make_interval(mins=>v_minutes));
      end if;
    end if;
  end if;
  return jsonb_build_object('transaction',pg_current_xact_id()::text);
end; $$;

create or replace function public.set_question_timer_vote(
  p_room_id uuid,p_question_id uuid,p_round_id uuid,p_participant_id uuid,p_keep_going boolean
) returns void language plpgsql security invoker set search_path='' as $$
declare v_end timestamptz;
begin
  if p_keep_going is null then raise exception 'invalid_timer_vote' using errcode='PT400'; end if;
  -- The visitor lock checks admission, session, bans and room state and
  -- shares the room lock with other voters. Also protect against a ban
  -- hiding the timed question without taking the room lock.
  perform public.lock_participant(p_room_id,p_participant_id);
  select ends_at into v_end from public.question_timers
    where room_id=p_room_id and question_id=p_question_id and round_id=p_round_id for share;
  if not found or v_end>clock_timestamp() then raise exception 'timer_changed' using errcode='PT409'; end if;
  insert into public.question_timer_votes(room_id,round_id,participant_id,keep_going)
    values(p_room_id,p_round_id,p_participant_id,p_keep_going)
    on conflict (room_id,participant_id) do update set keep_going=excluded.keep_going
      where question_timer_votes.keep_going<>excluded.keep_going;
end; $$;

-- The shared body stays stable between changes. Subtract the snapshot's
-- readAt (also epoch milliseconds) from endsAt for server-relative time.
-- Only counts cross the public boundary, and only after the deadline.
create or replace function public.question_timer_state(p_room_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'questionId',t.question_id,'roundId',t.round_id,'endsAt',extract(epoch from t.ends_at)*1000,
    'state',case when t.ends_at>statement_timestamp() then 'running' else 'expired' end)
    || case when t.ends_at<=statement_timestamp() then (
      select jsonb_build_object('keepGoing',count(*) filter (where v.keep_going),
        'moveOn',count(*) filter (where not v.keep_going))
      from public.question_timer_votes v where v.room_id=t.room_id and v.round_id=t.round_id
    ) else '{}'::jsonb end
  from public.question_timers t where t.room_id=p_room_id;
$$;

create or replace function public.question_feed(
  p_room_id uuid,p_participant_id uuid default null,p_moderator boolean default false,
  p_sort text default 'top',p_after jsonb default null,p_limit integer default 50,p_view text default null
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_now_id uuid;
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
    ) select coalesce(jsonb_agg(jsonb_build_object('id',id,'body',body,
      'answer_body',case when not unpublished_email_reply then answer_body end,
      'answered_at',case when not unpublished_email_reply then answered_at end,
      'marked_answered_at',case when status='answered' then marked_answered_at end,
      'status',status,'moderation_source',moderation_source,'pinned',pinned,'vote_count',vote_count,'created_at',created_at,
      'display_name',(select display_name from public.participants p where p.id=page.participant_id),
      'mine',coalesce(participant_id=p_participant_id,false),
      'voted',exists(select 1 from public.votes v where v.question_id=page.id and v.participant_id=p_participant_id),
      'participant_id',case when p_moderator then participant_id else null end,
      'cursor',jsonb_build_object('bucket',bucket,'pin',pin_order,'score',score,'time',time_order::text,'id',id)) order by time_order,id),'[]'::jsonb) from page);
  else
    -- Only current-session Top screens promote Now. Keep the existing
    -- buckets (including waiting order) and room-wide API cursors intact.
    if p_sort='top' and p_view in ('queue','active','screen') then
      select question_id into v_now_id from public.question_timers where room_id=p_room_id;
    end if;
    -- A pre-migration Top cursor for a waiting row used negative time.
    -- Restart that page so it cannot replay a boundary in the reversed queue.
    if p_moderator and p_view='queue' and p_sort='top'
      and (p_after->>'bucket')::integer=0 and (p_after->>'time')::numeric<0 then
      p_after := null;
    end if;
    return (with ranked as (
      select q.*,case when q.id=v_now_id then -1
        when p_sort='faq' then case q.status when 'answered' then 0 when 'approved' then 1 else 2 end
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
    ) select coalesce(jsonb_agg(jsonb_build_object('id',id,'body',body,
      'answer_body',case when not unpublished_email_reply then answer_body end,
      'answered_at',case when not unpublished_email_reply then answered_at end,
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

-- One statement snapshot for the list, clock and first eligible Start or
-- Up next, even on a later page or Recent. Audience uses public rows only.
create or replace function public.console_question_page(p_room_id uuid,p_sort text,p_view text,p_after jsonb default null)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'readAt',extract(epoch from statement_timestamp())*1000,
    'timer',public.question_timer_state(r.id),
    'startedMinutes',t.started_minutes,
    'nextQuestionId',candidate.id,
    'upNextId',case when candidate.pinned then candidate.id end,
    'snapshot',pg_current_snapshot()::text,
    'questions',public.question_feed(p_room_id,p_moderator=>(p_view is distinct from 'active'),p_sort=>p_sort,p_after=>p_after,p_view=>p_view),
    'rejectedCount',rejected.total,
    'roomRejectedCount',rejected.room_total,
    'rejected',case when rejected.total>0 then
      public.question_feed(p_room_id,p_moderator=>true,p_sort=>'recent',p_view=>'ai_rejected')
      else '[]'::jsonb end)
  from (select count(*) as room_total,
    count(*) filter (where session_id=(select current_session_id from public.rooms where id=p_room_id)) as total
    from public.questions where p_view='queue' and room_id=p_room_id and status='hidden' and moderation_source='ai') rejected
  left join public.rooms r on r.id=p_room_id and r.status='open' and p_view in ('queue','active')
  left join public.question_timers t on t.room_id=r.id
  left join lateral (
    select q.id,q.pinned from public.questions q
    where q.room_id=r.id and q.session_id=r.current_session_id and q.status='approved'
      and q.id is distinct from t.question_id and (r.question_minutes is not null or q.pinned)
    order by q.pinned desc,q.vote_count desc,q.created_at,q.id limit 1
  ) candidate on true;
$$;

-- Initial participant and presenter reads skip Now when choosing Up next.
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
    'readAt',extract(epoch from statement_timestamp())*1000,
    'timer',case when not banned and r.question_minutes is not null then public.question_timer_state(r.id) end,
    'upNextId',case when not banned and r.status='open' then (
      select q.id from public.questions q where q.room_id=r.id and q.session_id=r.current_session_id
        and q.status='approved' and q.pinned
        and q.id is distinct from (select question_id from public.question_timers where room_id=r.id)
      order by q.vote_count desc,q.created_at,q.id limit 1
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
    'timer',case when r.question_minutes is not null then public.question_timer_state(r.id) end,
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

-- Only the two cookie-aware reads add the visitor's own choice. Bind it
-- to the round so an older private read cannot check a new round's button.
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
    'timerVote',case when r.question_minutes is not null then (
      select jsonb_build_object('roundId',tv.round_id,'keepGoing',tv.keep_going)
      from public.question_timer_votes tv where tv.room_id=r.id and tv.participant_id=p.id
    ) end,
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
  || case when r.status='open' and r.question_minutes is not null and b.expires_at is null then
    jsonb_build_object('timerVote',(
      select jsonb_build_object('roundId',tv.round_id,'keepGoing',tv.keep_going)
      from public.question_timer_votes tv where tv.room_id=r.id and tv.participant_id=p.id
    )) else '{}'::jsonb end
  from public.rooms r
  left join public.participants p on p.room_id = r.id and p.token_hash = p_token_hash
  left join public.participant_bans b on b.workspace_id=r.workspace_id
    and b.token_hash=p_token_hash and b.expires_at > now()
  where r.code = upper(p_code);
$$;

revoke all on function public.check_question_timer(),
  public.clear_question_timer(),
  public.change_console_question(uuid,uuid,uuid,text),
  public.change_question_timer(uuid,uuid,uuid,uuid,text,uuid,integer),
  public.set_question_timer_vote(uuid,uuid,uuid,uuid,boolean),
  public.question_timer_state(uuid),
  public.question_feed(uuid,uuid,boolean,text,jsonb,integer,text),
  public.console_question_page(uuid,text,text,jsonb),
  public.public_room_snapshot(text,text,text,jsonb,integer,text),
  public.shared_room_feed(text),
  public.participant_room_feed(text,text,text,jsonb,text),
  public.participant_waiting_state(text,text)
  from public,anon,authenticated;
grant execute on function public.check_question_timer(),
  public.clear_question_timer(),
  public.change_console_question(uuid,uuid,uuid,text),
  public.change_question_timer(uuid,uuid,uuid,uuid,text,uuid,integer),
  public.set_question_timer_vote(uuid,uuid,uuid,uuid,boolean),
  public.question_timer_state(uuid),
  public.question_feed(uuid,uuid,boolean,text,jsonb,integer,text),
  public.console_question_page(uuid,text,text,jsonb),
  public.public_room_snapshot(text,text,text,jsonb,integer,text),
  public.shared_room_feed(text),
  public.participant_room_feed(text,text,text,jsonb,text),
  public.participant_waiting_state(text,text)
  to service_role;

commit;
