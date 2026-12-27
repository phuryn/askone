begin;
set local lock_timeout = '5s';
-- Keep closes and schedule edits out of the gap between replacement and backfill.
lock table public.rooms in share row exclusive mode;

-- Keep the four-argument signature for existing callers. A saved date protects
-- a closed room equally whether the host opens it or it opens by itself.
create or replace function public.organization_room_deadline(
  p_closed_at timestamptz,p_starts_at timestamptz,p_auto_open boolean,p_previous timestamptz
) returns timestamptz language sql stable security invoker set search_path='' as $$
  select greatest(p_previous,
    greatest(p_closed_at,p_starts_at) + interval '30 days');
$$;

update public.rooms r
  set purge_after=public.organization_room_deadline(r.closed_at,r.starts_at,r.schedule_auto_open,r.purge_after)
  where r.status='closed' and r.starts_at is not null
    and exists (select 1 from public.workspaces w where w.id=r.workspace_id and w.kind='organization');

create function public.move_question_to_current_session(
  p_workspace_id uuid,p_room_id uuid,p_question_id uuid
) returns void language plpgsql security invoker set search_path='' as $$
declare
  v_room public.rooms;
  v_session uuid;
begin
  select r.* into v_room from public.rooms r
    where r.id=p_room_id and r.workspace_id=p_workspace_id
      and exists (select 1 from public.workspaces w where w.id=r.workspace_id and w.kind='organization')
    for update;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;

  select session_id into v_session from public.questions
    where room_id=v_room.id and id=p_question_id for update;
  if not found then raise exception 'question_not_found' using errcode='PT404'; end if;
  if v_room.status<>'open' or v_room.current_session_id is null then
    raise exception 'room_not_open' using errcode='P0002';
  end if;
  if v_session=v_room.current_session_id then
    raise exception 'question_already_current' using errcode='P0002';
  end if;

  -- Match the opening trigger's carry-over, without its status or recency filter.
  update public.questions set session_id=v_room.current_session_id,moderation_undo=null,
    ai_review_batch=null,ai_review_finished=false
    where room_id=v_room.id and id=p_question_id;
end; $$;

revoke all on function public.organization_room_deadline(timestamptz,timestamptz,boolean,timestamptz),
  public.move_question_to_current_session(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.organization_room_deadline(timestamptz,timestamptz,boolean,timestamptz),
  public.move_question_to_current_session(uuid,uuid,uuid) to service_role;

commit;
