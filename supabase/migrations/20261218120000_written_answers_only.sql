begin;
set local lock_timeout = '3s';

-- The console and close share this view. A spoken answer still needs text.
-- Include nonbreaking spaces and the BOM trimmed by the app even where the
-- database locale excludes them from [:space:].
create or replace view public.email_waiting_questions with (security_invoker=true) as
  select q.room_id,q.id as question_id,f.clerk_user_id
  from public.questions q
  join public.answer_follows f on f.participant_id=q.participant_id and f.room_id=q.room_id
  where q.status in ('pending','approved','answered')
    and (q.answer_body is null or q.answer_body !~ '[^[:space:]\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]')
    and not exists (select 1 from public.answer_send_questions l
      join public.answer_sends s on s.id=l.send_id where l.question_id=q.id
        and s.result in ('accepted','inactive'));
revoke all on public.email_waiting_questions from public,anon,authenticated,service_role;
grant select on public.email_waiting_questions to service_role;

-- Close counts every outstanding answer. The ready flag controls the hint
-- in the reminder and keeps reversible changes out of both Send paths.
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
    and q.status in ('approved','answered') and q.answer_body ~ '[^[:space:]\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF]'
    and not exists (select 1 from public.participant_bans b where b.workspace_id=p_workspace_id
      and b.token_hash=p.token_hash and b.expires_at>p_now)
    and not exists (select 1 from public.answer_send_questions l
      join public.answer_sends s on s.id=l.send_id where l.question_id=q.id
        and (s.result in ('accepted','inactive') or
          (s.result='reserved' and s.started_at>public.answer_lease_cutoff(p_now))))
$$;
revoke all on function public.outstanding_answer_questions(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.outstanding_answer_questions(uuid,uuid,timestamptz) to service_role;

commit;
