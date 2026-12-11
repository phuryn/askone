-- The global name breaker from 20261211100000 allowed 50,000 attempts per UTC
-- day: five workspace allowances (10,000 each). Anyone who knows five open
-- room codes could exhaust it in minutes with fresh visitor cookies (100
-- admitted per Free room, 10 attempts a minute each) and stop display names
-- everywhere until midnight UTC. Questions need about 100 workspaces with open
-- AI rooms to exhaust their 100,000. Raising names to 500,000 puts the same
-- order of cost in front of both, for about $9 a day at the 2026-09-21
-- measured $0.0000179 per name call (assumption: price unchanged). Review
-- round 0 by the coordinator, 2026-12-11, from the builder's own question.
create or replace function public.reserve_ai_dispatch(p_kind text, p_day date)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  v_limit integer := case p_kind when 'question' then 100000 when 'name' then 500000 end;
  v_count integer;
begin
  if v_limit is null or p_day is null then raise exception 'invalid_ai_dispatch_bucket'; end if;
  -- Once full, a flood only reads the counter. The upsert handles races at
  -- the boundary without ever allowing the total to exceed the limit.
  if exists (select 1 from public.ai_dispatch_usage
    where day = p_day and kind = p_kind and count >= v_limit) then return false; end if;
  insert into public.ai_dispatch_usage (day, kind, count) values (p_day, p_kind, 1)
    on conflict (day, kind) do update set count = public.ai_dispatch_usage.count + 1
    where public.ai_dispatch_usage.count < v_limit
    returning count into v_count;
  if v_count = v_limit then
    -- Log once for the UTC bucket, even if refusals continue all day.
    raise log 'askone_ai_dispatch_ceiling_reached kind=% day=%', p_kind, p_day;
  end if;
  return v_count is not null;
end; $$;

revoke all on function public.reserve_ai_dispatch(text, date) from public, anon, authenticated;
grant execute on function public.reserve_ai_dispatch(text, date) to service_role;
