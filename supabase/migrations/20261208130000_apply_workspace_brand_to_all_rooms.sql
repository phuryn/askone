-- Premium Save applies to all owned room states. Free Keep this choice still
-- clears active stamps only. The app supplies the configured demo code.
-- Keep four-argument RPC calls callable during the schema-first rollout.
drop function public.save_workspace_brand(uuid,text,text,boolean);

create function public.save_workspace_brand(
  p_workspace_id uuid,p_scheme text,p_color text,p_branding boolean,p_demo_code text default null
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_restamped integer;
begin
  if p_scheme is null or p_scheme not in ('askone','lake','lagoon','grape','custom')
    or ((p_scheme = 'custom') is distinct from (p_color is not null))
    or (p_color is not null and p_color !~ '^#[0-9A-F]{6}$')
    or p_branding is null then raise exception 'invalid_brand'; end if;
  perform 1 from public.workspaces where id=p_workspace_id and kind='organization' for update;
  if not found then raise exception 'workspace_not_found' using errcode='PT404'; end if;
  insert into public.workspace_brand(workspace_id,scheme,color,saved_at)
    values(p_workspace_id,p_scheme,p_color,pg_catalog.now())
    on conflict(workspace_id) do update set scheme=excluded.scheme,color=excluded.color,saved_at=excluded.saved_at;

  -- Clear any legacy demo stamp when saving its workspace.
  update public.rooms set branding_enabled=(p_branding and code is distinct from p_demo_code)
    where workspace_id=p_workspace_id
      and (p_branding or status in ('open','prepared') or code=p_demo_code)
      and branding_enabled is distinct from (p_branding and code is distinct from p_demo_code);
  get diagnostics v_restamped = row_count;
  return jsonb_build_object('restamped',v_restamped);
end; $$;

revoke all on function public.save_workspace_brand(uuid,text,text,boolean,text) from public,anon,authenticated;
grant execute on function public.save_workspace_brand(uuid,text,text,boolean,text) to service_role;
