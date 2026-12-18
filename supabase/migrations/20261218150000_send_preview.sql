begin;
set local lock_timeout = '3s';

-- Only an explicit review needs the text. Keep prepare_answer_send's polling
-- and reservation paths unchanged. Aggregate the same ready rows once, in
-- question order across the room, never in recipient order.
create function public.preview_answer_send(
  p_workspace_id uuid,p_room_id uuid,p_demo_code text default null
) returns jsonb language sql stable security invoker set search_path='' as $$
  select (
    select jsonb_build_object(
      'answers',count(*),
      'people',count(distinct f.clerk_user_id),
      'questions',coalesce(jsonb_agg(jsonb_build_object('question',q.body,'answer',q.answer_body)
        order by q.created_at,q.id),'[]'::jsonb))
    from public.ready_answer_questions(p_workspace_id,p_room_id,statement_timestamp()) f
    join public.questions q on q.id=f.question_id
  )
  from public.rooms r join public.workspaces w on w.id=r.workspace_id
  where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization'
    and r.answers_by_email and r.code is distinct from p_demo_code
    and not exists (select 1 from public.demo_room_resets d where d.room_id=r.id)
$$;
revoke all on function public.preview_answer_send(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.preview_answer_send(uuid,uuid,text) to service_role;

commit;
