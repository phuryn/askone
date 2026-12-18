begin;
set local lock_timeout = '3s';

-- One participant in one room, even when the browser's token spans rooms.
-- participants_id_room_key (20260916111649) makes both room IDs enforceable.
-- Removing the participant (including room purge or demo reset) removes both.
create table if not exists public.follow_tickets (
  participant_id uuid primary key,
  room_id uuid not null,
  ticket_hash text not null unique check (ticket_hash ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz not null default clock_timestamp(),
  foreign key (participant_id,room_id) references public.participants(id,room_id) on delete cascade
);
create index if not exists follow_tickets_room_idx on public.follow_tickets(room_id);
create index if not exists follow_tickets_expiry_idx on public.follow_tickets(issued_at,participant_id);

-- No question list or address. Later questions have the same room and asker.
-- Only active follows keep the random group alive for the future email Stop.
create table if not exists public.answer_follows (
  participant_id uuid primary key,
  room_id uuid not null,
  clerk_user_id text not null check (clerk_user_id ~ '^user_[a-zA-Z0-9_-]+$'),
  group_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (participant_id,room_id) references public.participants(id,room_id) on delete cascade
);
create index if not exists answer_follows_room_idx on public.answer_follows(room_id);
create index if not exists answer_follows_account_idx on public.answer_follows(clerk_user_id);

alter table public.follow_tickets enable row level security;
alter table public.answer_follows enable row level security;
revoke all on public.follow_tickets, public.answer_follows from public, anon, authenticated, service_role;
grant select, insert, delete on public.follow_tickets, public.answer_follows to service_role;
-- The pruner's FOR UPDATE and the group read's FOR KEY SHARE each require
-- UPDATE on at least one column. Neither can change the participant or account.
grant update (issued_at) on public.follow_tickets to service_role;
grant update (group_id) on public.answer_follows to service_role;

-- The server supplies the browser feature switch and configured demo code.
-- A pending question counts. Never make this a probe of moderation decisions.
create or replace function public.follow_eligible(
  p_room_id uuid,p_participant_id uuid,p_allow_closed boolean,p_demo_code text
) returns boolean language sql stable security invoker set search_path='' as $$
  select exists (
    select 1 from public.participants p
    join public.rooms r on r.id=p.room_id
    join public.workspaces w on w.id=r.workspace_id
    where p.room_id=p_room_id and p.id=p_participant_id
      and w.kind='organization' and r.answers_by_email
      and (r.status='open' or (p_allow_closed and r.status='closed'))
      and r.code is distinct from p_demo_code
      and not exists (select 1 from public.demo_room_resets d where d.room_id=r.id)
      and not exists (select 1 from public.participant_bans b where b.workspace_id=w.id
        and b.token_hash=p.token_hash and b.expires_at > now())
      and exists (select 1 from public.questions q where q.room_id=r.id and q.participant_id=p.id)
      and not exists (select 1 from public.answer_follows f where f.participant_id=p.id)
  );
$$;

-- Private lookup only. A host-visible participant UUID is never proof.
-- A returning visitor can still stop after close, a ban or either switch going off.
create or replace function public.my_follow_state(
  p_room_id uuid,p_token_hash text,p_enabled boolean,p_demo_code text default null
) returns text language sql stable security invoker set search_path='' as $$
  select coalesce((
    select case
      when exists (select 1 from public.answer_follows f where f.participant_id=p.id) then 'following'
      when p_enabled and public.follow_eligible(p.room_id,p.id,false,p_demo_code) then 'available'
      else 'hidden' end
    from public.participants p where p.room_id=p_room_id and p.token_hash=p_token_hash
  ),'hidden');
$$;

-- Same advisory lock as ban_participant, then room, then (when needed)
-- account. Recheck under lock. A retry replaces this participant's proof.
create or replace function public.issue_follow_ticket(
  p_room_id uuid,p_token_hash text,p_ticket_hash text,p_enabled boolean,p_demo_code text default null
) returns boolean language plpgsql security invoker set search_path='' as $$
declare v_workspace uuid; v_participant uuid;
begin
  select r.workspace_id,p.id into v_workspace,v_participant
    from public.rooms r join public.participants p on p.room_id=r.id
    where r.id=p_room_id and p.token_hash=p_token_hash;
  if not found or p_ticket_hash is null or p_ticket_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'follow_not_found' using errcode='PT404';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_workspace::text || ':' || p_token_hash,0));
  perform 1 from public.rooms where id=p_room_id and workspace_id=v_workspace for update;
  if not found or p_enabled is not true or not public.follow_eligible(p_room_id,v_participant,false,p_demo_code) then
    raise exception 'follow_not_found' using errcode='PT404';
  end if;
  delete from public.follow_tickets where participant_id=v_participant;
  insert into public.follow_tickets(participant_id,room_id,ticket_hash)
    values(v_participant,p_room_id,p_ticket_hash);
  return true;
end; $$;

-- GET can show only the room. A ticket issued while open may finish after
-- close. Disabling the setting instead voids outstanding proof permanently.
create or replace function public.review_follow_ticket(
  p_ticket_hash text,p_enabled boolean,p_demo_code text default null
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare v_review jsonb;
begin
  select jsonb_build_object('code',r.code,'name',r.name,'branded',r.branding_enabled) into v_review
    from public.follow_tickets t join public.rooms r on r.id=t.room_id
    where t.ticket_hash=p_ticket_hash and t.issued_at > statement_timestamp()-interval '10 minutes'
      and p_enabled and public.follow_eligible(t.room_id,t.participant_id,true,p_demo_code);
  if not found then raise exception 'follow_not_found' using errcode='PT404'; end if;
  return v_review;
end; $$;

-- Only the current verified Clerk session supplies p_clerk_user_id. The
-- reviewed room code guards against a second tab replacing the path cookie.
create or replace function public.confirm_follow(
  p_ticket_hash text,p_room_code text,p_clerk_user_id text,p_enabled boolean,p_demo_code text default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_workspace uuid; v_room uuid; v_token text; v_participant uuid; v_group uuid; v_review jsonb;
begin
  select r.workspace_id,r.id,p.token_hash into v_workspace,v_room,v_token
    from public.follow_tickets t join public.rooms r on r.id=t.room_id
    join public.participants p on p.id=t.participant_id and p.room_id=r.id
    where t.ticket_hash=p_ticket_hash and r.code=p_room_code;
  if not found or p_clerk_user_id is null or p_clerk_user_id !~ '^user_[a-zA-Z0-9_-]+$' then
    raise exception 'follow_not_found' using errcode='PT404';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_workspace::text || ':' || v_token,0));
  perform 1 from public.rooms where id=v_room and workspace_id=v_workspace and code=p_room_code for update;
  if not found then raise exception 'follow_not_found' using errcode='PT404'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('askone:follow:' || p_clerk_user_id,0));
  v_review := public.review_follow_ticket(p_ticket_hash,p_enabled,p_demo_code);

  -- Serialize first follows across rooms. Keep a surviving group row until
  -- commit even if another room is being purged. Recheck expiry after waits.
  select group_id into v_group from public.answer_follows
    where clerk_user_id=p_clerk_user_id limit 1 for key share;
  delete from public.follow_tickets where ticket_hash=p_ticket_hash and room_id=v_room
    and issued_at > clock_timestamp()-interval '10 minutes'
    returning participant_id into v_participant;
  if not found then raise exception 'follow_not_found' using errcode='PT404'; end if;
  insert into public.answer_follows(participant_id,room_id,clerk_user_id,group_id)
    values(v_participant,v_room,p_clerk_user_id,coalesce(v_group,gen_random_uuid()));
  return v_review;
end; $$;

-- Idempotent for a returning visitor. Take the room lock before reading the
-- account so a concurrent confirmation cannot revive a stopped follow.
create or replace function public.stop_follow(p_room_id uuid,p_token_hash text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare v_participant uuid; v_user text;
begin
  select p.id into v_participant from public.rooms r join public.participants p on p.room_id=r.id
    where r.id=p_room_id and p.token_hash=p_token_hash for update of r;
  if not found then raise exception 'follow_not_found' using errcode='PT404'; end if;
  select clerk_user_id into v_user from public.answer_follows where participant_id=v_participant;
  if found then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('askone:follow:' || v_user,0));
    delete from public.answer_follows where participant_id=v_participant;
  end if;
  delete from public.follow_tickets where participant_id=v_participant;
  return true;
end; $$;

-- Cover every writer of the room switch, including a direct off/on change.
create or replace function public.revoke_room_follow_tickets()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  delete from public.follow_tickets where room_id=new.id;
  return new;
end; $$;

drop trigger if exists revoke_room_follow_tickets on public.rooms;
create trigger revoke_room_follow_tickets after update of answers_by_email on public.rooms
  for each row when (old.answers_by_email and not new.answers_by_email)
  execute function public.revoke_room_follow_tickets();

-- The room filter lets the integration harness exercise cleanup in isolation.
create or replace function public.prune_follow_tickets(p_now timestamptz,p_room_id uuid default null)
returns integer language plpgsql security invoker set search_path='' as $$
declare v_deleted integer;
begin
  with expired as (
    select ticket_hash from public.follow_tickets
      where issued_at <= p_now-interval '10 minutes' and (p_room_id is null or room_id=p_room_id)
      order by issued_at,participant_id limit 10000 for update skip locked
  )
  delete from public.follow_tickets t using expired e where t.ticket_hash=e.ticket_hash;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end; $$;

-- Preserve the job, slot guard, other cleanups and response from 20261213230000.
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
  perform public.prune_action_limits(v_now);
  perform public.prune_mcp_oauth_admission(v_now);
  v_org := public.run_organization_purge();
  perform public.prune_follow_tickets(v_now);
  return v_rooms || jsonb_build_object('mcpCallsDeleted',v_calls,'organizationPurge',v_org);
end; $$;

revoke all on function public.follow_eligible(uuid,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.follow_eligible(uuid,uuid,boolean,text) to service_role;
revoke all on function public.my_follow_state(uuid,text,boolean,text) from public, anon, authenticated;
grant execute on function public.my_follow_state(uuid,text,boolean,text) to service_role;
revoke all on function public.issue_follow_ticket(uuid,text,text,boolean,text) from public, anon, authenticated;
grant execute on function public.issue_follow_ticket(uuid,text,text,boolean,text) to service_role;
revoke all on function public.review_follow_ticket(text,boolean,text) from public, anon, authenticated;
grant execute on function public.review_follow_ticket(text,boolean,text) to service_role;
revoke all on function public.confirm_follow(text,text,text,boolean,text) from public, anon, authenticated;
grant execute on function public.confirm_follow(text,text,text,boolean,text) to service_role;
revoke all on function public.stop_follow(uuid,text) from public, anon, authenticated;
grant execute on function public.stop_follow(uuid,text) to service_role;
revoke all on function public.revoke_room_follow_tickets() from public, anon, authenticated;
grant execute on function public.revoke_room_follow_tickets() to service_role;
revoke all on function public.prune_follow_tickets(timestamptz,uuid) from public, anon, authenticated;
grant execute on function public.prune_follow_tickets(timestamptz,uuid) to service_role;
revoke all on function public.run_zoom_expiry() from public, anon, authenticated;
grant execute on function public.run_zoom_expiry() to service_role;

commit;
