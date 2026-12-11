-- Deletion is a member-console operation. Bind the room to the authorized
-- organization again inside the transaction, before touching any question.
create function public.delete_question(p_workspace_id uuid,p_room_id uuid,p_question_id uuid)
returns integer language plpgsql security invoker set search_path='' as $$
declare v_deleted integer;
begin
  perform 1 from public.rooms r join public.workspaces w on w.id=r.workspace_id
    where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization'
      and r.status in ('open','closed') for update of r;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;

  -- The comment lives on the question; votes are removed by their FK.
  delete from public.questions
    where id=p_question_id and room_id=p_room_id
      and (status<>'hidden' or moderation_source='ai');
  get diagnostics v_deleted = row_count;
  return v_deleted;
end; $$;

create function public.delete_ai_rejected_questions(p_workspace_id uuid,p_room_id uuid)
returns integer language plpgsql security invoker set search_path='' as $$
declare v_deleted integer;
begin
  perform 1 from public.rooms r join public.workspaces w on w.id=r.workspace_id
    where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization'
      and r.status in ('open','closed') for update of r;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;

  -- Ban spans rooms and takes no room lock. Match its question lock order
  -- and recheck the AI-hidden predicate if a ban won a question lock.
  perform q.id from public.questions q
    where q.room_id=p_room_id and q.status='hidden' and q.moderation_source='ai'
    order by q.id for update;
  delete from public.questions
    where room_id=p_room_id and status='hidden' and moderation_source='ai';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end; $$;

revoke all on function public.delete_question(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.delete_ai_rejected_questions(uuid,uuid) from public,anon,authenticated;
grant execute on function public.delete_question(uuid,uuid,uuid) to service_role;
grant execute on function public.delete_ai_rejected_questions(uuid,uuid) to service_role;
