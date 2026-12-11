-- Restore only the presenter action's status and pin. Match the room-before-
-- question lock order of set_question_status and the organization binding of
-- the console. The caller authorizes the member and holds the prior pin.
create function public.undo_presenter_question(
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
    pinned=(v_to='approved' and coalesce(p_was_pinned,false))
    where id=p_question_id and room_id=p_room_id and status=v_from;
  return found;
end; $$;

revoke all on function public.undo_presenter_question(uuid,uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.undo_presenter_question(uuid,uuid,uuid,text,boolean) to service_role;
