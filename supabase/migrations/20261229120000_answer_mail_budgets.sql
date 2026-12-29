begin;
set local lock_timeout = '5s';

-- A reservation may have reached Postmark even if its lease expires. Charge it
-- once on its own UTC day. A later day always starts with independent counters.
create table public.answer_mail_usage (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  day date not null,
  count integer not null check (count > 0),
  primary key (day,workspace_id)
);
create index answer_mail_usage_workspace_idx on public.answer_mail_usage(workspace_id);
create table public.answer_mail_global_usage (
  day date primary key,
  count integer not null check (count > 0)
);

alter table public.answer_mail_usage enable row level security;
alter table public.answer_mail_global_usage enable row level security;
revoke all on public.answer_mail_usage, public.answer_mail_global_usage from public,anon,authenticated;
grant all on public.answer_mail_usage, public.answer_mail_global_usage to service_role;

-- Both reservation paths use these defaults. Only isolated counter tests
-- supply different limits and a date outside the live dispatch window.
create or replace function public.reserve_answer_mail(
  p_workspace_id uuid,p_day date,p_count integer,
  p_workspace_limit integer default 1000,p_global_limit integer default 5000
) returns void language plpgsql security invoker set search_path='' as $$
begin
  if p_count is null or p_count < 1 or p_workspace_limit is null or p_workspace_limit < 1
    or p_global_limit is null or p_global_limit < 1 then raise exception 'invalid_limit'; end if;

  -- Each upsert locks its row before testing the remaining allowance. Always
  -- take the workspace first so a full tenant need never lock the global row.
  insert into public.answer_mail_usage as u(workspace_id,day,count)
    select p_workspace_id,p_day,p_count where p_count <= p_workspace_limit
    on conflict (day,workspace_id) do update set count=u.count+excluded.count
      where u.count <= p_workspace_limit-excluded.count;
  if not found then raise exception 'answer_mail_workspace_limit' using errcode='PT429'; end if;

  insert into public.answer_mail_global_usage as g(day,count)
    select p_day,p_count where p_count <= p_global_limit
    on conflict (day) do update set count=g.count+excluded.count
      where g.count <= p_global_limit-excluded.count;
  if not found then raise exception 'answer_mail_global_limit' using errcode='PT429'; end if;
end; $$;

-- Based on 20261225140000_session_reads.
create or replace function public.prepare_answer_send(
  p_workspace_id uuid,p_room_id uuid,p_reserve boolean,p_demo_code text default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_now timestamptz;
  v_cutoff timestamptz;
  v_output jsonb;
begin
  if p_reserve then
    -- The first counter insert checks its workspace FK. Take that key lock
    -- before the room, in the same order as workspace settings and opening.
    perform 1 from public.workspaces where id=p_workspace_id for key share;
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
      (q.session_id<>r.current_session_id) as earlier,
      case when q.answer_body ~ '[^[:space:]]' then q.answer_body end as comment
    from public.ready_answer_questions(p_workspace_id,p_room_id,v_now) f
    join public.questions q on q.id=f.question_id
    join public.rooms r on r.id=q.room_id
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
      jsonb_agg(jsonb_build_object('id',q.id,'question',q.body,'comment',q.comment,'status',q.status,'earlier',q.earlier)
        order by q.created_at,q.id) as questions
    from reserved l join ready q on q.id=l.question_id group by l.send_id,q.clerk_user_id,q.group_id
  )
  select jsonb_build_object('answers',count(*),'people',count(distinct clerk_user_id),
    'markOnly',count(*) filter (where comment is null))
    || case when p_reserve then jsonb_build_object(
      'messages',coalesce((select jsonb_agg(m) from messages m),'[]'::jsonb),
      'room',(select jsonb_build_object('name',name,'code',code) from public.rooms where id=p_room_id),
      'answered',(select count(*) from public.questions where room_id=p_room_id and status='answered'),
      'answeredEarlier',exists(select 1 from public.questions q join public.rooms r on r.id=q.room_id
        where q.room_id=p_room_id and q.status='answered' and q.session_id<>r.current_session_id))
      else '{}'::jsonb end
    into v_output from ready;
  -- Count exactly the messages this call would hand to the transport. A refusal
  -- aborts this statement, including its attempts, question links and counters.
  if p_reserve and jsonb_array_length(v_output->'messages') > 0 then
    perform public.reserve_answer_mail(p_workspace_id,(v_now at time zone 'UTC')::date,
      jsonb_array_length(v_output->'messages'));
  end if;
  return v_output;
end; $$;

-- Based on 20261217180000_outstanding_answers.
create or replace function public.claim_closing_notice(
  p_workspace_id uuid,p_room_id uuid,p_closed_at timestamptz,p_recipient_hash text,p_demo_code text default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_people bigint;
  v_ready boolean;
  v_id uuid;
  v_now timestamptz;
begin
  perform 1 from public.workspaces where id=p_workspace_id for key share;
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
  -- Only the winning claim spends. A skipped reminder leaves no receipt.
  perform public.reserve_answer_mail(p_workspace_id,(v_now at time zone 'UTC')::date,1);
  return jsonb_build_object('id',v_id,'people',v_people,'ready',v_ready);
exception when sqlstate 'PT429' then
  return null;
end; $$;

-- Based on 20261217110000_answer_follows. Keep the existing job and lock.
create or replace function public.run_zoom_expiry()
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_slot timestamptz; v_inserted integer; v_now timestamptz := clock_timestamp(); v_calls integer; v_rooms jsonb; v_org jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('askone:zoom:lifecycle',0));
  v_slot := pg_catalog.date_trunc('hour',v_now) + pg_catalog.floor(extract(minute from v_now)/15)*interval '15 minutes';
  insert into public.job_runs(job,slot) values('zoom-expiry',v_slot) on conflict do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted=0 then return jsonb_build_object('skipped',true); end if;
  delete from public.job_runs where job='zoom-expiry' and slot < v_now-interval '7 days';
  delete from public.mcp_calls where id in (select c.id from public.mcp_calls c
    where c.called_at < v_now - interval '13 months' order by c.called_at limit 10000);
  get diagnostics v_calls = row_count;
  v_rooms := public.expire_zoom_rooms();
  -- Assumption: keep today and the previous UTC day for incident inspection.
  -- Bound workspace deletions per run as for the existing API log cleanup.
  delete from public.ai_name_usage u where (u.day, u.workspace_id) in (
    select n.day, n.workspace_id from public.ai_name_usage n
    where n.day < (v_now at time zone 'UTC')::date - 1 order by n.day, n.workspace_id limit 10000
  );
  delete from public.ai_dispatch_usage where day < (v_now at time zone 'UTC')::date - 1;
  -- Keep only today's reservations. At most 5,000 workspaces can spend per day.
  delete from public.answer_mail_usage u where (u.day,u.workspace_id) in (
    select m.day,m.workspace_id from public.answer_mail_usage m
    where m.day < (v_now at time zone 'UTC')::date order by m.day,m.workspace_id limit 10000
  );
  delete from public.answer_mail_global_usage where day < (v_now at time zone 'UTC')::date;
  perform public.prune_action_limits(v_now);
  perform public.prune_mcp_oauth_admission(v_now);
  v_org := public.run_organization_purge();
  perform public.prune_follow_tickets(v_now);
  return v_rooms || jsonb_build_object('mcpCallsDeleted',v_calls,'organizationPurge',v_org);
end; $$;

revoke all on function public.reserve_answer_mail(uuid,date,integer,integer,integer),
  public.prepare_answer_send(uuid,uuid,boolean,text),
  public.claim_closing_notice(uuid,uuid,timestamptz,text,text),
  public.run_zoom_expiry() from public,anon,authenticated;
grant execute on function public.reserve_answer_mail(uuid,date,integer,integer,integer),
  public.prepare_answer_send(uuid,uuid,boolean,text),
  public.claim_closing_notice(uuid,uuid,timestamptz,text,text),
  public.run_zoom_expiry() to service_role;

commit;
