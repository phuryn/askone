begin;
set local lock_timeout = '3s';

-- One opaque attempt per account. No account or follow identifier survives
-- here. The question link, never a participant or an address, spends an answer.
create table public.answer_sends (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  kind text not null default 'answers' check (kind in ('answers','reminder')),
  started_at timestamptz not null default clock_timestamp(),
  result text not null default 'reserved'
    check (result in ('reserved','accepted','refused','inactive','failed','expired')),
  message_id text,
  check ((result='accepted') = (message_id is not null)),
  check (message_id is null or btrim(message_id)<>'')
);
create index answer_sends_room_idx on public.answer_sends(room_id,result,started_at);

create table public.answer_send_questions (
  question_id uuid primary key references public.questions(id) on delete cascade,
  send_id uuid not null references public.answer_sends(id) on delete cascade
);
create index answer_send_questions_send_idx on public.answer_send_questions(send_id);
alter table public.answer_sends enable row level security;
alter table public.answer_send_questions enable row level security;
revoke all on public.answer_sends, public.answer_send_questions from public, anon, authenticated, service_role;
grant select,insert on public.answer_sends to service_role;
grant update(result,message_id) on public.answer_sends to service_role;
grant select,insert,delete on public.answer_send_questions to service_role;

-- The wall offers Undo for status changes that the console and API commit
-- immediately. Keep its window with the existing Undo metadata. Preserve
-- priorDecided for send-back. A later status transition clears the metadata.
create function public.change_presenter_status(
  p_question_id uuid,p_room_id uuid,p_from text[],p_to text
) returns void language plpgsql security invoker set search_path='' as $$
begin
  perform public.set_question_status(p_question_id,p_room_id,p_from,p_to);
  update public.questions set moderation_undo=coalesce(moderation_undo,'{}'::jsonb)
    || jsonb_build_object('issuedAt',clock_timestamp())
    where id=p_question_id and room_id=p_room_id;
end; $$;

-- The same snapshot supplies totals and, only on the confirmed path, the
-- server-private inputs. Neither a feed cursor nor the room status participates.
create function public.prepare_answer_send(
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
          and (s.result='accepted' or (s.result='reserved' and s.started_at>v_cutoff)))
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
create function public.finish_answer_send(
  p_room_id uuid,p_send_id uuid,p_result text,p_message_id text default null
) returns boolean language plpgsql security invoker set search_path='' as $$
begin
  if p_result is null or p_result not in ('accepted','refused','inactive','failed') then
    raise exception 'invalid_result' using errcode='22023';
  end if;
  perform 1 from public.rooms where id=p_room_id for share;
  update public.answer_sends set result=p_result,message_id=p_message_id
    where id=p_send_id and room_id=p_room_id and result='reserved';
  if not found then return false; end if;
  if p_result<>'accepted' then
    delete from public.answer_send_questions where send_id=p_send_id;
  end if;
  return true;
end; $$;

revoke all on function public.change_presenter_status(uuid,uuid,text[],text),
  public.prepare_answer_send(uuid,uuid,boolean,text),public.finish_answer_send(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.change_presenter_status(uuid,uuid,text[],text),
  public.prepare_answer_send(uuid,uuid,boolean,text),public.finish_answer_send(uuid,uuid,text,text)
  to service_role;

commit;
