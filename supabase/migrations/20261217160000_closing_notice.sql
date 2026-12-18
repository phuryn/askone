begin;
set local lock_timeout = '3s';

-- For reminders started_at is the exact close timestamp, never client time.
create unique index answer_reminder_per_close on public.answer_sends(room_id,started_at)
  where kind='reminder';

-- The console selects only question IDs for its page. Close aggregates the
-- same predicate over the room. No question text is needed for either read.
create view public.email_waiting_questions with (security_invoker=true) as
  select q.room_id,q.id as question_id,f.clerk_user_id
  from public.questions q
  join public.answer_follows f on f.participant_id=q.participant_id and f.room_id=q.room_id
  where q.status in ('pending','approved') and q.answer_body is null;
revoke all on public.email_waiting_questions from public,anon,authenticated,service_role;
grant select on public.email_waiting_questions to service_role;

-- Send and close share the selection, including the lease used for expiry.
create function public.answer_lease_cutoff(p_now timestamptz)
returns timestamptz language sql stable security invoker set search_path='' as $$
  select p_now - interval '30 seconds';
$$;

create function public.ready_answer_questions(p_workspace_id uuid,p_room_id uuid,p_now timestamptz)
returns table(question_id uuid,clerk_user_id text)
language sql stable security invoker set search_path='' as $$
  select q.id,f.clerk_user_id
  from public.questions q
  join public.rooms r on r.id=q.room_id and r.workspace_id=p_workspace_id
  join public.answer_follows f on f.participant_id=q.participant_id and f.room_id=q.room_id
  join public.participants p on p.id=f.participant_id and p.room_id=f.room_id
  where q.room_id=p_room_id
    and (q.status='answered' or (q.status='approved' and q.answer_body ~ '[^[:space:]]'))
    and coalesce((q.moderation_undo->>'issuedAt')::timestamptz <= p_now-interval '8 seconds',true)
    and not exists (select 1 from public.participant_bans b where b.workspace_id=p_workspace_id
      and b.token_hash=p.token_hash and b.expires_at>p_now)
    and not exists (select 1 from public.answer_send_questions l
      join public.answer_sends s on s.id=l.send_id where l.question_id=q.id
        and (s.result in ('accepted','inactive') or
          (s.result='reserved' and s.started_at>public.answer_lease_cutoff(p_now))))
$$;

-- B2.2 unchanged apart from the shared selector and cutoff.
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
    select q.id,q.created_at,q.status,q.body,f.clerk_user_id,
      case when q.answer_body ~ '[^[:space:]]' then q.answer_body end as comment
    from public.ready_answer_questions(p_workspace_id,p_room_id,v_now) f
    join public.questions q on q.id=f.question_id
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
    select l.send_id as id,q.clerk_user_id as account,
      jsonb_agg(jsonb_build_object('id',q.id,'question',q.body,'comment',q.comment,'status',q.status)
        order by q.created_at,q.id) as questions
    from reserved l join ready q on q.id=l.question_id group by l.send_id,q.clerk_user_id
  )
  select jsonb_build_object('answers',count(*),'people',count(distinct clerk_user_id),
    'markOnly',count(*) filter (where comment is null))
    || case when p_reserve then jsonb_build_object(
      'messages',coalesce((select jsonb_agg(m) from messages m),'[]'::jsonb),
      'room',(select jsonb_build_object('name',name,'code',code) from public.rooms where id=p_room_id),
      'answered',(select count(*) from public.questions where room_id=p_room_id and status='answered'))
      else '{}'::jsonb end
    into v_output from ready;
  return v_output;
end; $$;

-- Even an accidental follower completion for a reminder must leave follows alone.
create or replace function public.finish_answer_send(
  p_room_id uuid,p_send_id uuid,p_result text,p_message_id text default null,
  p_missing_account text default null
) returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if p_result is null or p_result not in ('accepted','refused','inactive','failed','missing')
     or (p_result='missing') <> (p_missing_account is not null) then
    raise exception 'invalid_result' using errcode='22023';
  end if;
  perform 1 from public.rooms where id=p_room_id for share;
  update public.answer_sends set result=p_result,message_id=p_message_id
    where id=p_send_id and room_id=p_room_id and kind='answers' and result='reserved';
  if not found then return false; end if;
  if p_result='missing' then
    -- Same room-before-account lock order as confirm_follow and stop_follow.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('askone:follow:' || p_missing_account,0));
    delete from public.answer_follows where room_id=p_room_id and clerk_user_id=p_missing_account;
  end if;
  if p_result not in ('accepted','inactive') then
    delete from public.answer_send_questions where send_id=p_send_id;
  end if;
  return true;
end; $$;

-- close_room can return an old CSV receipt or create one on an already
-- closed room. Only the request that found it open may attempt a reminder.
create function public.close_member_room(p_workspace_id uuid,p_room_id uuid,p_recipient_hash text)
returns table(did_close boolean,receipt public.close_emails)
language plpgsql security invoker set search_path='' as $$
begin
  select r.status='open' into did_close from public.rooms r
    where r.id=p_room_id and r.workspace_id=p_workspace_id for update;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  receipt := public.close_room(p_room_id,p_recipient_hash);
  return next;
end; $$;

-- Separate transaction. Never hold a room lock across Clerk or Postmark.
create function public.claim_closing_notice(
  p_workspace_id uuid,p_room_id uuid,p_closed_at timestamptz,p_recipient_hash text,p_demo_code text default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_people bigint;
  v_ready boolean;
  v_id uuid;
  v_now timestamptz;
begin
  perform 1 from public.rooms r
    join public.workspaces w on w.id=r.workspace_id
    join public.close_emails c on c.room_id=r.id and c.closed_at=r.closed_at
    where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization'
      and r.status='closed' and r.closed_at=p_closed_at and c.recipient_hash=p_recipient_hash
      and r.answers_by_email and r.code is distinct from p_demo_code
      and not exists (select 1 from public.demo_room_resets d where d.room_id=r.id)
    for update of r;
  if not found then return null; end if;
  v_now := clock_timestamp();
  select count(distinct clerk_user_id),bool_or(ready) into v_people,v_ready from (
    select clerk_user_id,false as ready from public.email_waiting_questions where room_id=p_room_id
    union all
    select clerk_user_id,true from public.ready_answer_questions(p_workspace_id,p_room_id,v_now)
  ) outstanding;
  if v_people=0 then return null; end if;
  insert into public.answer_sends(room_id,kind,started_at)
    values(p_room_id,'reminder',p_closed_at)
    on conflict (room_id,started_at) where kind='reminder' do nothing returning id into v_id;
  if not found then return null; end if;
  return jsonb_build_object('id',v_id,'people',v_people,'ready',v_ready);
end; $$;

revoke all on function public.answer_lease_cutoff(timestamptz),
  public.ready_answer_questions(uuid,uuid,timestamptz),
  public.close_member_room(uuid,uuid,text),
  public.claim_closing_notice(uuid,uuid,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.answer_lease_cutoff(timestamptz),
  public.ready_answer_questions(uuid,uuid,timestamptz),
  public.close_member_room(uuid,uuid,text),
  public.claim_closing_notice(uuid,uuid,timestamptz,text,text) to service_role;

commit;
