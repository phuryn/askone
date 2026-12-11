-- A reopen starts a new session, so `open for` counts from it (owner,
-- 2026-12-09: "I think the open time should reset"). Identical to
-- 20260921110000's reopen_room except for opened_at, stamped like open_room's.
create or replace function public.reopen_room(p_room_id uuid,p_open_limit integer,
  p_branding boolean default false,p_participant_cap integer default null)
returns public.rooms language plpgsql security invoker set search_path='' as $$
declare r public.rooms; w uuid;
begin
  select workspace_id into w from public.rooms where id=p_room_id;
  if not found then raise exception 'room_not_closed' using errcode='P0002'; end if;
  perform 1 from public.workspaces where id=w for update;
  select * into r from public.rooms where id=p_room_id for update;
  if r.status <> 'closed' then raise exception 'room_not_closed' using errcode='P0002'; end if;
  if p_open_limit is null or p_open_limit < 1 then raise exception 'invalid_limit'; end if;
  if p_participant_cap is null or p_participant_cap < 1 then raise exception 'invalid_limit'; end if;
  if (select count(*) from public.rooms where workspace_id=w and status='open') >= p_open_limit then
    raise exception 'room_limit_reached' using errcode='P0005';
  end if;
  -- A default is needed after p_branding, but an omitted quota is never an allowance.
  update public.rooms set status='open',opened_at=now(),closed_at=null,purge_after=null,
    branding_enabled=coalesce(p_branding,false),participant_cap=p_participant_cap
    where id=p_room_id returning * into r;
  return r;
end; $$;

revoke all on function public.reopen_room(uuid,integer,boolean,integer) from public,anon,authenticated;
grant execute on function public.reopen_room(uuid,integer,boolean,integer) to service_role;
