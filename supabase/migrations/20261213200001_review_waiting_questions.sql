begin;
-- Fail rather than queue question traffic behind a lock this migration waits for
-- (round 21 #2): a long-running transaction makes the apply fail, to be retried.
set local lock_timeout = '3s';

alter table public.rooms
  add column ai_review_batch timestamptz,
  add column ai_review_until timestamptz;
alter table public.questions
  add column ai_review_batch timestamptz,
  add column ai_review_finished boolean not null default false;
create index questions_ai_review_batch_idx on public.questions(room_id,ai_review_batch,created_at,id)
  where ai_review_batch is not null;

-- This also fences a review when a still-serving build changes the mode.
create function public.stop_review_on_mode_change()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if new.moderation is distinct from old.moderation then
    new.ai_review_batch := null;
    new.ai_review_until := null;
  end if;
  return new;
end; $$;

create trigger stop_review_on_mode_change before update of moderation on public.rooms
for each row execute function public.stop_review_on_mode_change();

create function public.console_moderation_confirmation(p_workspace_id uuid,p_room_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select public.room_moderation_state(r.id) || eligible.snapshot
  from public.rooms r join public.workspaces w on w.id=r.workspace_id
  cross join lateral (
    select jsonb_build_object('aiCount',count(q.id)::integer,
      'aiToken',pg_catalog.md5(coalesce(pg_catalog.string_agg(q.id::text,',' order by q.id),''))) as snapshot
    from public.questions q
    where q.room_id=r.id and q.status='pending' and not q.moderator_decided
      and q.ai_decided_at is null and r.status<>'prepared'
  ) eligible
  where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization';
$$;

create function public.set_console_moderation(
  p_workspace_id uuid,p_room_id uuid,p_moderation text,p_pending_token text,p_ai_allowance integer default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_state jsonb; v_result jsonb; v_batch timestamptz;
begin
  select r.* into v_room from public.rooms r join public.workspaces w on w.id=r.workspace_id
    where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization' for update of r;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  if p_moderation='ai' and v_room.moderation<>'ai' then
    perform q.id from public.questions q
      where q.room_id=p_room_id and q.status='pending' and not q.moderator_decided and q.ai_decided_at is null
      order by q.id for update;
    v_state := public.console_moderation_confirmation(p_workspace_id,p_room_id);
    if v_state->>'aiToken' is distinct from p_pending_token then
      return jsonb_build_object('applied',false,'confirmation',v_state);
    end if;
  end if;
  v_result := public.set_room_moderation(p_room_id,p_moderation<>'none',p_pending_token,p_moderation,p_ai_allowance);
  if not (v_result->>'applied')::boolean then
    return jsonb_build_object('applied',false,'confirmation',public.console_moderation_confirmation(p_workspace_id,p_room_id));
  end if;
  if p_moderation='ai' and v_room.moderation<>'ai' and (v_state->>'aiCount')::integer>0 then
    v_batch := clock_timestamp();
    update public.rooms set ai_review_batch=v_batch,ai_review_until=v_batch+interval '45 seconds' where id=p_room_id;
    -- Fence classifier responses that were started before this switch. Only a
    -- driver for this batch can apply a verdict after its reservation.
    update public.questions set ai_review_batch=v_batch,ai_review_finished=false,
      ai_usage_day=case when ai_dispatch_claim_id is not null then null else ai_usage_day end,
      ai_dispatch_claim_id=null,ai_dispatch_expires_at=null
      where room_id=p_room_id and status='pending' and not moderator_decided and ai_decided_at is null;
  end if;
  return v_result;
end; $$;

create function public.room_ai_review_progress(p_room_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('batch',r.ai_review_batch,'total',count(q.id)::integer,
    'remaining',count(q.id) filter (where q.status='pending' and not q.moderator_decided
      and q.ai_decided_at is null and not q.ai_review_finished)::integer)
  from public.rooms r join public.questions q on q.room_id=r.id and q.ai_review_batch=r.ai_review_batch
  where r.id=p_room_id and r.moderation='ai' and r.ai_review_until>statement_timestamp()
  group by r.ai_review_batch
  having count(q.id) filter (where q.status='pending' and not q.moderator_decided
      and q.ai_decided_at is null and not q.ai_review_finished)>0;
$$;

-- Reuse the participant claim, expiry and global spend counter. A closed
-- room can be reviewed only through an explicit console switch and live batch.
create function public.claim_question_moderation(
  p_room_id uuid,p_question_id uuid,p_skip_provider boolean,p_review_batch timestamptz
) returns table (claim_id uuid,status text) language plpgsql security invoker set search_path='' as $$
declare v_q public.questions; v_room public.rooms; v_back_review boolean;
begin
  select * into v_room from public.rooms where id=p_room_id for share;
  select * into v_q from public.questions where id=p_question_id and room_id=p_room_id for update;
  if not found then return; end if;
  v_back_review := p_review_batch is not null and p_review_batch is not distinct from v_q.ai_review_batch
    and p_review_batch is not distinct from v_room.ai_review_batch
    and coalesce(v_room.ai_review_until>clock_timestamp(),false) and not v_q.ai_review_finished and not v_q.moderator_decided;
  if (v_q.ai_review_batch is not null and not v_back_review)
    or (v_room.status<>'open' and not (v_back_review and v_room.status='closed'))
    or v_room.moderation<>'ai' or v_q.status<>'pending'
    or v_q.moderation_source<>'ai' or v_q.ai_usage_day is null
    or v_q.ai_decided_at is not null or v_q.ai_dispatch_expires_at>clock_timestamp() then
    return query select null::uuid,v_q.status::text;
    return;
  end if;

  if p_skip_provider is true then
    v_q := public.finish_ai_moderation_claim(p_room_id,p_question_id,v_q.ai_dispatch_claim_id);
  elsif public.reserve_ai_dispatch('question',(clock_timestamp() at time zone 'UTC')::date) then
    update public.questions set ai_dispatch_claim_id=gen_random_uuid(),
      ai_dispatch_expires_at=clock_timestamp()+interval '30 seconds'
      where id=p_question_id returning * into v_q;
    return query select v_q.ai_dispatch_claim_id,v_q.status::text;
    return;
  else
    v_q := public.finish_ai_moderation_claim(p_room_id,p_question_id,v_q.ai_dispatch_claim_id);
  end if;
  return query select null::uuid,v_q.status::text;
end; $$;

create or replace function public.claim_ai_moderation(
  p_room_id uuid,p_question_id uuid,p_skip_provider boolean default false
) returns table (claim_id uuid,status text) language sql security invoker set search_path='' as $$
  select * from public.claim_question_moderation(p_room_id,p_question_id,p_skip_provider,null);
$$;

create function public.claim_waiting_question(
  p_workspace_id uuid,p_room_id uuid,p_question_id uuid,p_batch timestamptz,p_skip_provider boolean
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_q public.questions; v_claim uuid;
  v_day date := (clock_timestamp() at time zone 'UTC')::date; v_count integer;
begin
  select r.* into v_room from public.rooms r join public.workspaces w on w.id=r.workspace_id
    where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization' for update of r;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  if p_batch is null or p_batch is distinct from v_room.ai_review_batch or v_room.moderation<>'ai'
    or coalesce(v_room.ai_review_until<=clock_timestamp(),true) then
    return jsonb_build_object('outcome','ended');
  end if;
  select * into v_q from public.questions where id=p_question_id and room_id=p_room_id and ai_review_batch=p_batch
    and status='pending' and not moderator_decided and ai_decided_at is null and not ai_review_finished for update;
  if not found or v_q.ai_dispatch_expires_at>clock_timestamp() then
    return jsonb_build_object('outcome','waiting');
  end if;
  if v_q.ai_usage_day is distinct from v_day then
    insert into public.ai_moderation_usage(workspace_id,day,count) values(v_room.workspace_id,v_day,1)
      on conflict(workspace_id,day) do update set count=public.ai_moderation_usage.count+1
      where public.ai_moderation_usage.count<v_room.ai_question_allowance returning count into v_count;
    if v_count is null then
      update public.rooms set ai_review_until=null where id=p_room_id;
      return jsonb_build_object('outcome','ended');
    end if;
  end if;
  update public.rooms set ai_review_until=clock_timestamp()+interval '45 seconds' where id=p_room_id;
  update public.questions set moderation_source='ai',ai_usage_day=v_day where id=p_question_id;
  select c.claim_id into v_claim from public.claim_question_moderation(p_room_id,p_question_id,p_skip_provider,p_batch) c;
  if v_claim is not null then return jsonb_build_object('outcome','claimed','claim',v_claim); end if;
  update public.questions set ai_review_finished=true where id=p_question_id;
  if not p_skip_provider then
    update public.rooms set ai_review_until=null where id=p_room_id;
    return jsonb_build_object('outcome','ended');
  end if;
  return jsonb_build_object('outcome','waiting');
end; $$;

create function public.finish_waiting_question(
  p_workspace_id uuid,p_room_id uuid,p_question_id uuid,p_batch timestamptz,p_claim_id uuid,
  p_status text default null,p_model text default null,p_probability numeric default null
) returns boolean language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_q public.questions;
begin
  select r.* into v_room from public.rooms r join public.workspaces w on w.id=r.workspace_id
    where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization' for update of r;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  select * into v_q from public.questions where id=p_question_id and room_id=p_room_id and ai_review_batch=p_batch
    and ai_dispatch_claim_id=p_claim_id for update;
  if not found then return false; end if;
  if v_room.ai_review_batch is distinct from p_batch or v_room.moderation<>'ai'
    or coalesce(v_room.ai_review_until<=clock_timestamp(),true)
    or v_q.moderator_decided or v_q.status<>'pending' or v_q.ai_dispatch_expires_at<=clock_timestamp() then
    -- Record a returned verdict for accounting and future eligibility.
    -- The only status a superseded claim can apply is the status it already has.
    perform public.finish_ai_moderation_claim(p_room_id,p_question_id,p_claim_id,
      case when p_status is not null then 'pending' end,p_model,p_probability);
    update public.questions set ai_review_finished=true where id=p_question_id;
    return false;
  end if;
  perform public.finish_ai_moderation_claim(p_room_id,p_question_id,p_claim_id,p_status,p_model,p_probability);
  update public.questions set ai_review_finished=true where id=p_question_id;
  if p_status is null then update public.rooms set ai_review_until=null where id=p_room_id; end if;
  return p_status is not null;
end; $$;

revoke all on function public.stop_review_on_mode_change(), public.console_moderation_confirmation(uuid,uuid),
  public.set_console_moderation(uuid,uuid,text,text,integer), public.room_ai_review_progress(uuid),
  public.claim_ai_moderation(uuid,uuid,boolean), public.claim_question_moderation(uuid,uuid,boolean,timestamptz),
  public.claim_waiting_question(uuid,uuid,uuid,timestamptz,boolean),
  public.finish_waiting_question(uuid,uuid,uuid,timestamptz,uuid,text,text,numeric) from public,anon,authenticated;
grant execute on function public.stop_review_on_mode_change(), public.console_moderation_confirmation(uuid,uuid),
  public.set_console_moderation(uuid,uuid,text,text,integer), public.room_ai_review_progress(uuid),
  public.claim_ai_moderation(uuid,uuid,boolean), public.claim_question_moderation(uuid,uuid,boolean,timestamptz),
  public.claim_waiting_question(uuid,uuid,uuid,timestamptz,boolean),
  public.finish_waiting_question(uuid,uuid,uuid,timestamptz,uuid,text,text,numeric) to service_role;

commit;
