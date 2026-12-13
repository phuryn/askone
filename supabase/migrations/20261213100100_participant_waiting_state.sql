begin;

-- This poll reads the visitor's moderation state only. It never joins a
-- visitor, reads the room feed, counts votes or collects survey results.
create function public.participant_waiting_state(p_code text, p_token_hash text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'readAt', extract(epoch from statement_timestamp()) * 1000,
    'banExpiresAt', (
      select b.expires_at from public.participant_bans b
      where b.workspace_id = r.workspace_id and b.token_hash = p_token_hash and b.expires_at > now()
    ),
    'nameBlockedUntil', public.participant_name_block_expiry(r.workspace_id, p_token_hash),
    'questions', case when r.status = 'open' then coalesce((
      select jsonb_agg(jsonb_build_object('id', q.id, 'status', q.status) order by q.id)
      from public.questions q
      where q.room_id = r.id and q.participant_id = p.id
        and (q.status in ('pending', 'approved', 'answered') or (q.status = 'hidden' and q.moderation_source = 'ai'))
    ), '[]'::jsonb) end
  )
  from public.rooms r
  left join public.participants p on p.room_id = r.id and p.token_hash = p_token_hash
  where r.code = upper(p_code);
$$;

revoke all on function public.participant_waiting_state(text,text) from public, anon, authenticated;
grant execute on function public.participant_waiting_state(text,text) to service_role;

commit;
