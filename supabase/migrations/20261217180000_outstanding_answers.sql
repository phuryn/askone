begin;
set local lock_timeout = '3s';

-- Mark unanswered can return a spent question to Moderate. Neither the
-- console nor the closing reminder should offer to email that question again.
create or replace view public.email_waiting_questions with (security_invoker=true) as
  select q.room_id,q.id as question_id,f.clerk_user_id
  from public.questions q
  join public.answer_follows f on f.participant_id=q.participant_id and f.room_id=q.room_id
  where q.status in ('pending','approved') and q.answer_body is null
    and not exists (select 1 from public.answer_send_questions l
      join public.answer_sends s on s.id=l.send_id where l.question_id=q.id
        and s.result in ('accepted','inactive'));
revoke all on public.email_waiting_questions from public,anon,authenticated,service_role;
grant select on public.email_waiting_questions to service_role;

-- Close counts every outstanding answer. The ready flag controls the hint
-- in the reminder and keeps reversible changes out of both Send paths.
create function public.outstanding_answer_questions(p_workspace_id uuid,p_room_id uuid,p_now timestamptz)
returns table(question_id uuid,clerk_user_id text,ready boolean)
language sql stable security invoker set search_path='' as $$
  select q.id,f.clerk_user_id,
    coalesce((q.moderation_undo->>'issuedAt')::timestamptz <= p_now-interval '8 seconds',true) as ready
  from public.questions q
  join public.rooms r on r.id=q.room_id and r.workspace_id=p_workspace_id
  join public.answer_follows f on f.participant_id=q.participant_id and f.room_id=q.room_id
  join public.participants p on p.id=f.participant_id and p.room_id=f.room_id
  where q.room_id=p_room_id
    and (q.status='answered' or (q.status='approved' and q.answer_body ~ '[^[:space:]]'))
    and not exists (select 1 from public.participant_bans b where b.workspace_id=p_workspace_id
      and b.token_hash=p.token_hash and b.expires_at>p_now)
    and not exists (select 1 from public.answer_send_questions l
      join public.answer_sends s on s.id=l.send_id where l.question_id=q.id
        and (s.result in ('accepted','inactive') or
          (s.result='reserved' and s.started_at>public.answer_lease_cutoff(p_now))))
$$;
revoke all on function public.outstanding_answer_questions(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.outstanding_answer_questions(uuid,uuid,timestamptz) to service_role;

create or replace function public.ready_answer_questions(p_workspace_id uuid,p_room_id uuid,p_now timestamptz)
returns table(question_id uuid,clerk_user_id text)
language sql stable security invoker set search_path='' as $$
  select q.question_id,q.clerk_user_id
  from public.outstanding_answer_questions(p_workspace_id,p_room_id,p_now) q
  where q.ready
$$;

create or replace function public.claim_closing_notice(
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
    select clerk_user_id,ready from public.outstanding_answer_questions(p_workspace_id,p_room_id,v_now)
  ) outstanding;
  if v_people=0 then return null; end if;
  insert into public.answer_sends(room_id,kind,started_at)
    values(p_room_id,'reminder',p_closed_at)
    on conflict (room_id,started_at) where kind='reminder' do nothing returning id into v_id;
  if not found then return null; end if;
  return jsonb_build_object('id',v_id,'people',v_people,'ready',v_ready);
end; $$;

commit;
