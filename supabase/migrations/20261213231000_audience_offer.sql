begin;

create table public.room_offer_daily_totals (
  day date not null,
  variant text not null check (variant in ('today','plugins')),
  placement text not null,
  destination text not null,
  count bigint not null check (count > 0),
  primary key (day,variant,placement,destination),
  check (
    (placement = 'join' and destination = 'room')
    or (
      placement in ('footer','closed','survey')
      and ((variant = 'today' and destination = 'askone')
        or (variant = 'plugins' and destination in ('claude','chatgpt')))
    )
  )
);
alter table public.room_offer_daily_totals enable row level security;
revoke all on table public.room_offer_daily_totals from public, anon, authenticated;
grant select, insert, update, delete on table public.room_offer_daily_totals to service_role;

create function public.count_room_offer(p_variant text,p_placement text,p_destination text)
returns void language sql security invoker set search_path='' as $$
  insert into public.room_offer_daily_totals as existing (day,variant,placement,destination,count)
    values ((clock_timestamp() at time zone 'UTC')::date,p_variant,p_placement,p_destination,1)
  on conflict (day,variant,placement,destination) do update set count=existing.count+1;
$$;

-- The existing participant insert is the once-only event. Existing visitors
-- and repeated actions keep their usual last-seen update without a count.
create function public.join_room_with_offer(p_room_id uuid,p_token_hash text,p_variant text)
returns public.participants language plpgsql security invoker set search_path = '' as $$
declare v_p public.participants; v_workspace uuid; v_cap integer; v_count integer; v_banned_until timestamptz; v_branded boolean;
begin
  select workspace_id into v_workspace from public.rooms where id=p_room_id;
  if v_workspace is null then raise exception 'room_not_open' using errcode='P0002'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_workspace::text || ':' || p_token_hash, 0));
  select expires_at into v_banned_until from public.participant_bans
    where workspace_id=v_workspace and token_hash=p_token_hash
      and expires_at > now();
  if found then
    raise exception 'participant_banned:%', v_banned_until using errcode='P0004';
  end if;
  select * into v_p from public.participants where room_id=p_room_id and token_hash=p_token_hash;
  if found then
    perform 1 from public.rooms where id=p_room_id and status='open' for share;
    if not found then raise exception 'room_not_open' using errcode='P0002'; end if;
    update public.participants set last_seen_at=now() where id=v_p.id returning * into v_p;
    return v_p;
  end if;
  select participant_cap, branding_enabled into v_cap, v_branded from public.rooms where id=p_room_id and status='open' for update;
  if v_cap is null then raise exception 'room_not_open' using errcode='P0002'; end if;
  select count(*) into v_count from public.participants where room_id=p_room_id;
  if v_count >= v_cap then raise exception 'room_full' using errcode='P0003'; end if;
  insert into public.participants(room_id,token_hash) values(p_room_id,p_token_hash) returning * into v_p;
  if p_variant is not null and not v_branded then
    perform public.count_room_offer(p_variant, 'join', 'room');
  end if;
  return v_p;
end; $$;

create or replace function public.join_room(p_room_id uuid,p_token_hash text)
returns public.participants language sql security invoker set search_path='' as $$
  select * from public.join_room_with_offer(p_room_id,p_token_hash,null);
$$;

revoke all on function public.count_room_offer(text,text,text) from public, anon, authenticated;
revoke all on function public.join_room_with_offer(uuid,text,text) from public, anon, authenticated;
revoke all on function public.join_room(uuid,text) from public, anon, authenticated;
grant execute on function public.count_room_offer(text,text,text) to service_role;
grant execute on function public.join_room_with_offer(uuid,text,text) to service_role;
grant execute on function public.join_room(uuid,text) to service_role;

commit;
