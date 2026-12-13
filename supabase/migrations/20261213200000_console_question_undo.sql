begin;
-- Fail rather than queue question traffic behind a lock this migration waits for
-- (round 21 #2): a long-running transaction makes the apply fail, to be retried.
set local lock_timeout = '3s';

alter table public.questions
  add column moderator_decided boolean not null default false,
  add column moderation_undo jsonb;

-- A waiting row from before this migration could have been sent back.
update public.questions set moderator_decided=true where status='pending';

-- A new status, a pin change or a ban supersedes an Undo. A vote or a plain
-- comment does not. The legacy presenter also needs the prior decision flag.
create function public.track_question_moderation()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if new.status='hidden' and new.moderation_source='person' then new.moderator_decided := true; end if;
  if new.status is distinct from old.status or new.pinned is distinct from old.pinned
    or new.moderation_source is distinct from old.moderation_source
    or (new.status='hidden' and new.moderation_source='person') then
    new.moderation_undo := null;
  end if;
  if new.moderator_decided and old.status='approved' and new.status='pending' then
    new.moderation_undo := jsonb_build_object('priorDecided',old.moderator_decided);
  end if;
  return new;
end; $$;

create trigger track_question_moderation before update of status,pinned,moderation_source on public.questions
for each row execute function public.track_question_moderation();

create or replace function public.set_question_status(p_question_id uuid,p_room_id uuid,p_from text[],p_to text)
returns public.questions language plpgsql security invoker set search_path='' as $$
declare v_q public.questions;
begin
  if p_to not in ('pending','approved','hidden','answered') then raise exception 'invalid_status'; end if;
  perform 1 from public.rooms where id=p_room_id for share;
  update public.questions set status=p_to,pinned=case when p_to='approved' then pinned else false end,
    moderation_source='person',moderator_decided=true
    where id=p_question_id and room_id=p_room_id and status=any(p_from)
      and (status<>'hidden' or (status='hidden' and moderation_source='ai' and p_to='approved'))
    returning * into v_q;
  if not found then raise exception 'question_not_moderatable' using errcode='P0002'; end if;
  return v_q;
end; $$;

create or replace function public.save_question_answer(
  p_room_id uuid,p_question_id uuid,p_answer text,p_mark_answered boolean default false
) returns public.questions language plpgsql security invoker set search_path='' as $$
declare v_q public.questions; v_answer text := nullif(pg_catalog.btrim(p_answer),'');
begin
  if v_answer is not null and char_length(v_answer)>1000 then
    raise exception 'answer_too_long' using errcode='22001';
  end if;
  perform 1 from public.rooms where id=p_room_id for update;
  if not found then raise exception 'question_not_moderatable' using errcode='P0002'; end if;
  select * into v_q from public.questions where id=p_question_id and room_id=p_room_id for update;
  if not found or v_q.status='hidden' then
    raise exception 'question_not_moderatable' using errcode='P0002';
  end if;
  if v_q.status='pending' then
    raise exception 'question_not_commentable' using errcode='P0002';
  end if;
  update public.questions set
    answer_body=v_answer,
    answered_at=case when v_answer is null then null else clock_timestamp() end,
    status=case when p_mark_answered then 'answered' else status end,
    pinned=case when p_mark_answered then false else pinned end,
    moderator_decided=case when p_mark_answered then true else moderator_decided end
    where id=p_question_id returning * into v_q;
  return v_q;
end; $$;

create or replace function public.undo_presenter_question(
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
    pinned=(v_to='approved' and coalesce(p_was_pinned,false)),
    moderator_decided=case when p_action='sendBack'
      then coalesce((moderation_undo->>'priorDecided')::boolean,moderator_decided)
      else moderator_decided end
    where id=p_question_id and room_id=p_room_id and status=v_from;
  return found;
end; $$;

-- Capture the prior state in the same transaction that changes it. Only a
-- token produced by that transaction can restore a human-hidden question.
create function public.change_console_question(
  p_workspace_id uuid,p_room_id uuid,p_question_id uuid,p_decision text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_previous public.questions; v_from text; v_to text; v_token uuid := gen_random_uuid();
begin
  case p_decision
    when 'approve' then v_from := 'pending'; v_to := 'approved';
    when 'reject' then v_from := 'pending'; v_to := 'hidden';
    when 'recover' then v_from := 'hidden'; v_to := 'approved';
    else raise exception 'invalid_console_decision' using errcode='22023';
  end case;
  perform 1 from public.rooms r join public.workspaces w on w.id=r.workspace_id
    where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization' for share of r;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  select * into v_previous from public.questions where id=p_question_id and room_id=p_room_id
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

create function public.undo_console_question(
  p_workspace_id uuid,p_room_id uuid,p_question_id uuid,p_token uuid
) returns text language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.rooms r join public.workspaces w on w.id=r.workspace_id
    where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization' for share of r;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  update public.questions set status=moderation_undo->>'from',
    pinned=(moderation_undo->>'pinned')::boolean,
    moderation_source=moderation_undo->>'source',
    moderator_decided=(moderation_undo->>'priorDecided')::boolean,
    moderation_undo=null
    where id=p_question_id and room_id=p_room_id and moderation_undo->>'token'=p_token::text
      and (moderation_undo->>'issuedAt')::timestamptz > clock_timestamp()-interval '30 seconds'
      and status=moderation_undo->>'to' and moderation_source='person';
  if not found then return null; end if;
  return pg_current_xact_id()::text;
end; $$;

-- Both lists and their MVCC snapshot come from the same statement. The
-- browser can tell whether a page render saw each committed mutation.
create function public.console_question_page(p_room_id uuid,p_sort text,p_view text,p_after jsonb default null)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'snapshot',pg_current_snapshot()::text,
    'questions',public.question_feed(p_room_id,p_moderator=>true,p_sort=>p_sort,p_after=>p_after,p_view=>p_view),
    'rejectedCount',rejected.total,
    'rejected',case when rejected.total>0 then
      public.question_feed(p_room_id,p_moderator=>true,p_sort=>'recent',p_view=>'ai_rejected')
      else '[]'::jsonb end)
  from (select count(*) as total from public.questions
    where p_view='queue' and room_id=p_room_id and status='hidden' and moderation_source='ai') rejected;
$$;

revoke all on function public.track_question_moderation(), public.set_question_status(uuid,uuid,text[],text),
  public.save_question_answer(uuid,uuid,text,boolean), public.undo_presenter_question(uuid,uuid,uuid,text,boolean),
  public.change_console_question(uuid,uuid,uuid,text), public.undo_console_question(uuid,uuid,uuid,uuid),
  public.console_question_page(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.track_question_moderation(), public.set_question_status(uuid,uuid,text[],text),
  public.save_question_answer(uuid,uuid,text,boolean), public.undo_presenter_question(uuid,uuid,uuid,text,boolean),
  public.change_console_question(uuid,uuid,uuid,text), public.undo_console_question(uuid,uuid,uuid,uuid),
  public.console_question_page(uuid,text,text,jsonb) to service_role;

commit;
