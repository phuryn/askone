begin;

-- A swap closes the source under the same locks as it opens the target. Build
-- the closer's CSV receipt before those locks are released, as a normal member
-- close does. The application attempts delivery and the reminder after commit.
create function public.close_and_open_member_room(
  p_workspace_id uuid, p_room_id uuid, p_close_id uuid, p_expected_status text,
  p_expected_session uuid, p_expected_close_session uuid, p_expected_start timestamptz, p_demo_code text,
  p_open_limit integer, p_participant_cap integer, p_branding boolean, p_ai_allowance integer, p_recipient_hash text
) returns table(opened_room public.rooms, receipt public.close_emails)
language plpgsql security invoker set search_path='' as $$
begin
  if p_recipient_hash is null then raise exception 'missing_recipient' using errcode='PT400'; end if;
  opened_room := public.close_and_open_room(
    p_workspace_id,p_room_id,p_close_id,p_expected_status,p_expected_session,p_expected_close_session,
    p_expected_start,p_demo_code,p_open_limit,p_participant_cap,p_branding,p_ai_allowance);
  receipt := public.close_room(p_close_id,p_recipient_hash);
  return next;
end; $$;

revoke all on function public.close_and_open_member_room(uuid,uuid,uuid,text,uuid,uuid,timestamptz,text,integer,integer,boolean,integer,text)
  from public, anon, authenticated;
grant execute on function public.close_and_open_member_room(uuid,uuid,uuid,text,uuid,uuid,timestamptz,text,integer,integer,boolean,integer,text)
  to service_role;

commit;
