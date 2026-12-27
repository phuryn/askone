begin;

-- One explicit retry from Open now. Use the same lock as every activation.
-- Do not disable anything on replay, after a downgrade, or if a place freed up.
create or replace function public.open_using_reservation(
  p_workspace_id uuid, p_release_code text, p_expected_start timestamptz, p_expected_zone text,
  p_demo_code text, p_open_limit integer, p_participant_cap integer, p_branding boolean,
  p_room_id uuid default null, p_code text default null, p_name text default null,
  p_moderation text default null, p_request_id uuid default null,
  p_ai_allowance integer default null, p_answers_by_email boolean default null
) returns table(opened_code text, opened_name text, released_code text, released_name text,
  deletion_at timestamptz, release_zone text)
language plpgsql security invoker set search_path='' as $$
declare
  v_target public.rooms;
  v_holder public.rooms;
  v_needs_slot boolean;
begin
  perform 1 from public.workspaces where id=p_workspace_id and kind='organization' for update;
  if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
  if p_open_limit is null or p_open_limit < 1 then raise exception 'invalid_limit'; end if;

  if p_room_id is not null then
    select r.* into v_target from public.rooms r
      where r.workspace_id=p_workspace_id and r.id=p_room_id for update;
    if not found then raise exception 'room_not_found' using errcode='PT404'; end if;
    if v_target.status not in ('prepared','open') then
      raise exception 'room_not_prepared' using errcode='P0002';
    end if;
    v_needs_slot := v_target.status='prepared' and not v_target.schedule_auto_open;
  else
    if p_request_id is null or p_code is null or p_name is null or p_moderation is null then
      raise exception 'invalid_creation';
    end if;
    v_needs_slot := not exists (select 1 from public.rooms r
      where r.workspace_id=p_workspace_id and r.request_id=p_request_id);
  end if;

  if v_needs_slot and (select count(*) from public.active_rooms(p_workspace_id)) = p_open_limit then
    select r.* into v_holder from public.rooms r
      where r.workspace_id=p_workspace_id and r.code=p_release_code
        and r.status in ('prepared','closed') and r.schedule_auto_open
        and r.starts_at=p_expected_start and r.starts_tz=p_expected_zone
        and r.code is distinct from p_demo_code
        and not exists (select 1 from public.demo_room_resets d where d.room_id=r.id)
      for update;
    if not found then raise exception 'reservation_changed' using errcode='PT409'; end if;
    -- Keep the exact occurrence, repeat, carry-over, zone and deletion floor.
    v_holder := public.set_room_schedule(p_workspace_id,v_holder.id,p_demo_code,
      v_holder.starts_at,v_holder.starts_tz,p_auto_open => false);
    released_code := v_holder.code;
    released_name := v_holder.name;
    deletion_at := v_holder.purge_after;
    release_zone := v_holder.starts_tz;
  end if;

  -- The normal open checks capacity again. Any error rolls back the release.
  if p_room_id is not null then
    v_target := public.open_prepared_room(p_room_id,p_participant_cap,p_open_limit,p_branding);
  else
    v_target := public.open_room(p_workspace_id,p_code,p_name,p_participant_cap,p_open_limit,
      p_moderation <> 'none',p_request_id,p_branding,p_moderation,p_ai_allowance,p_answers_by_email);
  end if;
  opened_code := v_target.code;
  opened_name := v_target.name;
  return next;
end; $$;

revoke all on function public.open_using_reservation(uuid,text,timestamptz,text,text,integer,integer,boolean,
  uuid,text,text,text,uuid,integer,boolean) from public,anon,authenticated;
grant execute on function public.open_using_reservation(uuid,text,timestamptz,text,text,integer,integer,boolean,
  uuid,text,text,text,uuid,integer,boolean) to service_role;

commit;
