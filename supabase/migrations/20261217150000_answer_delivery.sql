begin;
set local lock_timeout = '3s';

-- B2.1 released every refusal. An inactive destination now spends its
-- questions without claiming acceptance. Missing Clerk destinations instead
-- end this account's follows here and release the links for a future opt-in.
alter table public.answer_sends drop constraint answer_sends_result_check;
alter table public.answer_sends add constraint answer_sends_result_check
  check (result in ('reserved','accepted','refused','inactive','failed','expired','missing'));

-- Same selection and locking as 20261217130000, except for the spent predicate.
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
  v_cutoff := v_now - interval '30 seconds';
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
    from public.questions q
    join public.answer_follows f on f.participant_id=q.participant_id and f.room_id=q.room_id
    join public.participants p on p.id=f.participant_id and p.room_id=f.room_id
    where q.room_id=p_room_id
      and (q.status='answered' or (q.status='approved' and q.answer_body ~ '[^[:space:]]'))
      and coalesce((q.moderation_undo->>'issuedAt')::timestamptz <= v_now-interval '8 seconds',true)
      and not exists (select 1 from public.participant_bans b where b.workspace_id=p_workspace_id
        and b.token_hash=p.token_hash and b.expires_at>v_now)
      and not exists (select 1 from public.answer_send_questions l
        join public.answer_sends s on s.id=l.send_id where l.question_id=q.id
          and (s.result in ('accepted','inactive') or (s.result='reserved' and s.started_at>v_cutoff)))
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

-- Serialize completion with expiry. A late reply cannot touch a successor's
-- reservation, nor recreate a question that has since been deleted.
drop function if exists public.finish_answer_send(uuid,uuid,text,text);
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
    where id=p_send_id and room_id=p_room_id and result='reserved';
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

revoke all on function public.finish_answer_send(uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.finish_answer_send(uuid,uuid,text,text,text) to service_role;

commit;
