begin;
set local lock_timeout = '3s';

create or replace function public.set_question_status(p_question_id uuid,p_room_id uuid,p_from text[],p_to text)
returns public.questions language plpgsql security invoker set search_path='' as $$
declare v_q public.questions;
begin
  if p_to not in ('pending','approved','hidden','answered') then raise exception 'invalid_status'; end if;
  perform 1 from public.rooms where id=p_room_id for share;
  if exists (select 1 from public.questions q join public.rooms r on r.id=q.room_id
      where q.id=p_question_id and r.id=p_room_id and q.session_id is distinct from r.current_session_id) then
    raise exception 'question_earlier_session' using errcode='P0002';
  end if;
  update public.questions set status=p_to,pinned=case when p_to='approved' then pinned else false end,
    marked_answered_at=case when p_to='answered' and status<>'answered' then clock_timestamp()
      else marked_answered_at end,
    moderation_source='person',moderator_decided=true
    where id=p_question_id and room_id=p_room_id and status=any(p_from)
      and (status<>'hidden' or (status='hidden' and moderation_source='ai' and p_to='approved'))
    returning * into v_q;
  if not found then raise exception 'question_not_moderatable' using errcode='P0002'; end if;
  return v_q;
end; $$;

create or replace function public.set_question_pinned(p_room_id uuid,p_question_id uuid,p_pinned boolean)
returns public.questions language plpgsql security invoker set search_path = '' as $$
declare v_q public.questions;
begin
  perform 1 from public.rooms where id=p_room_id for share;
  if exists (select 1 from public.questions q join public.rooms r on r.id=q.room_id
      where q.id=p_question_id and r.id=p_room_id and q.session_id is distinct from r.current_session_id) then
    raise exception 'question_earlier_session' using errcode='P0002';
  end if;
  update public.questions set pinned=p_pinned
    where id=p_question_id and room_id=p_room_id and status='approved' returning * into v_q;
  if not found then raise exception 'question_not_moderatable' using errcode='P0002'; end if;
  return v_q;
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
  -- Earlier allows a written answer only while the email mark remains.
  -- Pending replies stay private. No save here may change the question's status.
  if v_q.session_id is distinct from v_room.current_session_id then
    if p_mark_answered is not false or not v_room.answers_by_email or not exists (
      select 1 from public.email_waiting_questions e where e.room_id=p_room_id and e.question_id=p_question_id
    ) then raise exception 'question_earlier_session' using errcode='P0002'; end if;
  elsif v_q.status='pending' then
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

-- All public snapshots, both sorts, and the room-wide API (p_moderator=true)
-- share this projection. A status change alone never publishes a private reply.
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

create or replace function public.earlier_question_page(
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
      'display_name',p.display_name,
      'answer_body',case when not q.unpublished_email_reply
        or (q.status='pending' and p_moderator and p_workspace_id is not null) then q.answer_body end,
      'marked_answered_at',case when q.status='answered' then q.marked_answered_at end,
      'sessionId',q.session_id,'sessionStartedAt',q.started_at,'sessionCount',g.total,'sessionAnswered',g.answered
    ) order by q.started_at desc,q.session_id desc,q.created_at desc,q.id desc)
    from page q join groups g on g.session_id=q.session_id
    left join public.participants p on p.room_id=q.room_id and p.id=q.participant_id),'[]'::jsonb)
  ) from room;
$$;

-- Screens retain here_now for this session. API participants and active both span the room.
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
      and q.status='answered') as session_answered_count,
    (select count(*) from public.participants p where p.room_id=r.id
      and p.last_seen_at > now() - interval '5 minutes') as room_here_now
  from public.rooms r;

-- A ban acts on the person across the workspace. Its initiating question
-- must still be current. Match lock_participant's token-before-room order.
create or replace function public.ban_question_author(
  p_room_id uuid,p_question_id uuid,p_participant_id uuid,p_banned_by text
) returns timestamptz language plpgsql security invoker set search_path='' as $$
declare v_workspace uuid; v_token text;
begin
  select r.workspace_id,p.token_hash into v_workspace,v_token
    from public.participants p join public.rooms r on r.id=p.room_id
    where p.id=p_participant_id and p.room_id=p_room_id;
  if not found then raise exception 'participant_not_found' using errcode='P0002'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_workspace::text || ':' || v_token,0));
  perform 1 from public.rooms where id=p_room_id and workspace_id=v_workspace for share;
  if not found then raise exception 'participant_not_found' using errcode='P0002'; end if;
  perform 1 from public.questions q join public.rooms r on r.id=q.room_id
    where r.id=p_room_id and q.id=p_question_id and q.participant_id=p_participant_id
      and q.session_id=r.current_session_id;
  if not found then raise exception 'question_earlier_session' using errcode='P0002'; end if;
  return public.ban_participant(p_room_id,p_participant_id,p_banned_by);
end; $$;

-- Compare the five saved fields, including a null date, before applying edits
-- or removal. A blocked occurrence remains editable even when already due.
create or replace function public.save_room_schedule(
  p_workspace_id uuid,p_room_id uuid,p_demo_code text,p_expected jsonb,
  p_starts_at timestamptz default null,p_starts_tz text default null,
  p_repeat text default null,p_auto_open boolean default null,p_carry_over boolean default null
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms;
begin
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
    p_repeat,p_auto_open,p_carry_over);
end; $$;

revoke all on function public.ban_question_author(uuid,uuid,uuid,text),
  public.save_room_schedule(uuid,uuid,text,jsonb,timestamptz,text,text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.ban_question_author(uuid,uuid,uuid,text),
  public.save_room_schedule(uuid,uuid,text,jsonb,timestamptz,text,text,boolean,boolean) to service_role;

commit;
