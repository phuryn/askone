begin;
set local lock_timeout = '5s';

-- A room can consume its scheduled date before a lost Prepare response is
-- retried. Keep the date/zone from that request separate from the live schedule.
alter table public.rooms add column prepare_creation_start jsonb;

update public.rooms
  set prepare_creation_start=jsonb_build_array(extract(epoch from starts_at),starts_tz)
  where status='prepared' and request_id is not null and duplicated_from is null
    and api_creation_payload is null;

create or replace function public.prepare_room(
  p_workspace_id uuid,p_code text,p_name text,p_moderated boolean,
  p_starts_at timestamptz default null,p_request_id uuid default null,
  p_prepared_limit integer default null,p_starts_tz text default null,
  p_moderation text default null,p_ai_allowance integer default null,
  p_branding boolean default false,p_answers_by_email boolean default null
) returns public.rooms language plpgsql security invoker set search_path='' as $$
declare
  v_room public.rooms;
  v_count integer;
  v_moderation text;
  v_saved boolean;
  v_kind text;
  v_start jsonb := jsonb_build_array(extract(epoch from p_starts_at),p_starts_tz);
begin
  v_moderation := coalesce(p_moderation,case when p_moderated then 'manual' else 'none' end);
  if v_moderation not in ('none','manual','ai')
    or p_moderated is distinct from (v_moderation <> 'none') then raise exception 'invalid_moderation'; end if;
  if v_moderation='ai' and (p_ai_allowance is null or p_ai_allowance < 1) then raise exception 'invalid_limit'; end if;
  select last_answers_by_email,kind into v_saved,v_kind from public.workspaces
    where id=p_workspace_id and (kind='organization' or p_answers_by_email is null) for update;
  if not found then raise exception 'workspace_not_found' using errcode='PT404'; end if;
  if p_request_id is not null then
    select * into v_room from public.rooms where workspace_id=p_workspace_id and request_id=p_request_id for update;
    if found then
      if v_room.name is distinct from p_name or v_room.moderation is distinct from v_moderation
        or coalesce(v_room.prepare_creation_start,
          jsonb_build_array(extract(epoch from v_room.starts_at),v_room.starts_tz)) is distinct from v_start
      then raise exception 'request_conflict'; end if;
      return v_room;
    end if;
  end if;
  if p_prepared_limit is null or p_prepared_limit < 1 then raise exception 'invalid_limit'; end if;
  if p_starts_tz is not null and pg_catalog.char_length(p_starts_tz) not between 1 and 64 then raise exception 'invalid_starts_tz'; end if;
  select count(*) into v_count from public.rooms where workspace_id=p_workspace_id and status='prepared';
  if v_count >= p_prepared_limit then raise exception 'prepared_room_limit_reached' using errcode='P0005'; end if;
  insert into public.rooms(workspace_id,code,name,moderated,moderation,ai_question_allowance,
    status,opened_at,starts_at,starts_tz,request_id,branding_enabled,answers_by_email,schedule_auto_open,prepare_creation_start)
  values(p_workspace_id,p_code,p_name,v_moderation<>'none',v_moderation,
    case when v_moderation='ai' then p_ai_allowance else null end,
    'prepared',null,p_starts_at,p_starts_tz,p_request_id,coalesce(p_branding,false),coalesce(p_answers_by_email,false),
    v_kind='organization' and p_starts_at is not null,case when p_request_id is not null then v_start end)
    returning * into v_room;
  if p_answers_by_email is not null and p_answers_by_email is distinct from v_saved then
    update public.workspaces set last_answers_by_email=p_answers_by_email where id=p_workspace_id;
  end if;
  return v_room;
end; $$;

revoke all on function public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean,boolean) from public, anon, authenticated;
grant execute on function public.prepare_room(uuid,text,text,boolean,timestamptz,uuid,integer,text,text,integer,boolean,boolean) to service_role;

commit;
