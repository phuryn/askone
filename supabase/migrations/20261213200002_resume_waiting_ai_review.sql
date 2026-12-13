begin;
-- Fail rather than queue question traffic behind a lock this migration waits for
-- (round 21 #2): a long-running transaction makes the apply fail, to be retried.
set local lock_timeout = '3s';

-- Keep batches whose former lease elapsed. A null former lease records an
-- explicit stop (quota or provider refusal), so those batches stay stopped.
update public.rooms set ai_review_batch=null
  where ai_review_batch is not null and ai_review_until is null;

comment on column public.rooms.ai_review_batch is
  'An enrolled waiting-question review. Closing the console neither clears it nor starts any background work.';
comment on column public.rooms.ai_review_until is
  'Legacy enrollment marker retained for schema-first compatibility. The batch has no time limit.';

create or replace function public.room_ai_review_progress(p_room_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('batch',r.ai_review_batch,'total',count(q.id)::integer,
    'remaining',count(q.id) filter (where q.status='pending' and not q.moderator_decided
      and q.ai_decided_at is null and not q.ai_review_finished)::integer)
  from public.rooms r join public.questions q on q.room_id=r.id and q.ai_review_batch=r.ai_review_batch
  where r.id=p_room_id and r.moderation='ai'
  group by r.ai_review_batch
  having count(q.id) filter (where q.status='pending' and not q.moderator_decided
      and q.ai_decided_at is null and not q.ai_review_finished)>0;
$$;

-- Back-review validates the durable batch. An individual provider dispatch
-- still expires in 30 seconds, independent of how often the console wakes.
create or replace function public.claim_question_moderation(
  p_room_id uuid,p_question_id uuid,p_skip_provider boolean,p_review_batch timestamptz
) returns table (claim_id uuid,status text) language plpgsql security invoker set search_path='' as $$
declare v_q public.questions; v_room public.rooms; v_back_review boolean;
begin
  select * into v_room from public.rooms where id=p_room_id for share;
  select * into v_q from public.questions where id=p_question_id and room_id=p_room_id for update;
  if not found then return; end if;
  v_back_review := p_review_batch is not null and p_review_batch is not distinct from v_q.ai_review_batch
    and p_review_batch is not distinct from v_room.ai_review_batch
    and not v_q.ai_review_finished and not v_q.moderator_decided;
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

create or replace function public.claim_waiting_question(
  p_workspace_id uuid,p_room_id uuid,p_question_id uuid,p_batch timestamptz,p_skip_provider boolean
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_q public.questions; v_claim uuid;
  v_day date := (clock_timestamp() at time zone 'UTC')::date; v_count integer;
begin
  select r.* into v_room from public.rooms r join public.workspaces w on w.id=r.workspace_id
    where r.id=p_room_id and r.workspace_id=p_workspace_id and w.kind='organization' for update of r;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  if p_batch is null or p_batch is distinct from v_room.ai_review_batch or v_room.moderation<>'ai' then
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
      update public.rooms set ai_review_batch=null,ai_review_until=null where id=p_room_id;
      return jsonb_build_object('outcome','ended');
    end if;
  end if;
  update public.questions set moderation_source='ai',ai_usage_day=v_day where id=p_question_id;
  select c.claim_id into v_claim from public.claim_question_moderation(p_room_id,p_question_id,p_skip_provider,p_batch) c;
  if v_claim is not null then return jsonb_build_object('outcome','claimed','claim',v_claim); end if;
  update public.questions set ai_review_finished=true where id=p_question_id;
  if not p_skip_provider then
    update public.rooms set ai_review_batch=null,ai_review_until=null where id=p_room_id;
    return jsonb_build_object('outcome','ended');
  end if;
  return jsonb_build_object('outcome','waiting');
end; $$;

create or replace function public.finish_waiting_question(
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
  if p_status is null then
    update public.rooms set ai_review_batch=null,ai_review_until=null where id=p_room_id;
  end if;
  return p_status is not null;
end; $$;

revoke all on function
  public.room_ai_review_progress(uuid), public.claim_question_moderation(uuid,uuid,boolean,timestamptz),
  public.claim_waiting_question(uuid,uuid,uuid,timestamptz,boolean),
  public.finish_waiting_question(uuid,uuid,uuid,timestamptz,uuid,text,text,numeric) from public,anon,authenticated;
grant execute on function
  public.room_ai_review_progress(uuid), public.claim_question_moderation(uuid,uuid,boolean,timestamptz),
  public.claim_waiting_question(uuid,uuid,uuid,timestamptz,boolean),
  public.finish_waiting_question(uuid,uuid,uuid,timestamptz,uuid,text,text,numeric) to service_role;

commit;
