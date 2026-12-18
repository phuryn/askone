begin;
set local lock_timeout = '3s';

-- Bind on first dispatch, including groups formed before this migration.
-- Only live follows retain the lookup. A later follow inherits it even if
-- the first room is subsequently purged or stopped.
alter table public.answer_follows add column stop_hash text check (stop_hash ~ '^[0-9a-f]{64}$');
create index answer_follows_stop_idx on public.answer_follows(stop_hash) where stop_hash is not null;
create index answer_follows_group_idx on public.answer_follows(group_id);
grant update (stop_hash) on public.answer_follows to service_role;

create function public.inherit_answer_stop() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  -- confirm_follow holds the account lock through this insert.
  select f.stop_hash into new.stop_hash from public.answer_follows f
    where f.group_id=new.group_id and f.clerk_user_id=new.clerk_user_id limit 1;
  return new;
end; $$;
create trigger inherit_answer_stop before insert on public.answer_follows
  for each row execute function public.inherit_answer_stop();

-- As in 20261217160000, plus the original group in the private reservation.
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
    select q.id,q.created_at,q.status,q.body,f.clerk_user_id,a.group_id,
      case when q.answer_body ~ '[^[:space:]]' then q.answer_body end as comment
    from public.ready_answer_questions(p_workspace_id,p_room_id,v_now) f
    join public.questions q on q.id=f.question_id
    join public.answer_follows a on a.participant_id=q.participant_id and a.room_id=q.room_id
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
    select l.send_id as id,q.clerk_user_id as account,q.group_id,
      jsonb_agg(jsonb_build_object('id',q.id,'question',q.body,'comment',q.comment,'status',q.status)
        order by q.created_at,q.id) as questions
    from reserved l join ready q on q.id=l.question_id group by l.send_id,q.clerk_user_id,q.group_id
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

-- Last check after address lookup. Never rebind an old reservation to
-- a fresh follow. If a question or follow disappeared release the whole
-- message via finish_answer_send. No network I/O under these locks.
create function public.bind_answer_stop(
  p_room_id uuid,p_send_id uuid,p_group_id uuid,p_stop_hash text,p_count integer
) returns boolean language plpgsql security invoker set search_path='' as $$
declare v_user text;
begin
  perform 1 from public.rooms where id=p_room_id and answers_by_email for share;
  if not found or p_stop_hash is null then return false; end if;
  select clerk_user_id into v_user from public.answer_follows
    where room_id=p_room_id and group_id=p_group_id limit 1;
  if not found then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('askone:follow:' || v_user,0));
  if p_count is null or p_count<1 or p_count <> (
    select count(*) from public.answer_sends s
    join public.answer_send_questions l on l.send_id=s.id
    join public.questions q on q.id=l.question_id and q.room_id=s.room_id
    join public.answer_follows f on f.participant_id=q.participant_id and f.room_id=s.room_id
    where s.id=p_send_id and s.room_id=p_room_id and s.kind='answers' and s.result='reserved'
      and f.group_id=p_group_id and f.clerk_user_id=v_user
  ) then return false; end if;
  -- Fail closed on secret mismatch. Never invalidate links already mailed.
  if exists (select 1 from public.answer_follows where group_id=p_group_id
      and clerk_user_id=v_user and stop_hash<>p_stop_hash) then return false; end if;
  update public.answer_follows set stop_hash=p_stop_hash
    where group_id=p_group_id and clerk_user_id=v_user and stop_hash is null;
  return true;
end; $$;

create function public.stop_answer_mail(p_stop_hash text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare v_user text; v_group uuid; v_rooms uuid[];
begin
  select clerk_user_id,group_id into v_user,v_group from public.answer_follows
    where stop_hash=p_stop_hash limit 1;
  if not found then return false; end if;
  -- Lock rooms in a stable order before the same account lock as confirm_follow.
  select array_agg(locked.id) into v_rooms from (
    select r.id from public.rooms r where r.id in (
      select room_id from public.answer_follows where group_id=v_group and clerk_user_id=v_user
    ) order by r.id for update
  ) locked;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('askone:follow:' || v_user,0));
  -- A new room joined while we waited. Restart without taking a room lock
  -- under an account lock. A new group is deliberately outside this stop.
  if exists (select 1 from public.answer_follows where group_id=v_group and clerk_user_id=v_user
      and not (room_id=any(coalesce(v_rooms,'{}'::uuid[])))) then
    raise exception 'retry_stop' using errcode='40001';
  end if;
  delete from public.answer_follows where group_id=v_group and clerk_user_id=v_user and stop_hash=p_stop_hash;
  return found;
end; $$;

revoke all on function public.inherit_answer_stop(), public.bind_answer_stop(uuid,uuid,uuid,text,integer),
  public.stop_answer_mail(text) from public, anon, authenticated;
grant execute on function public.inherit_answer_stop(), public.bind_answer_stop(uuid,uuid,uuid,text,integer),
  public.stop_answer_mail(text) to service_role;
commit;
