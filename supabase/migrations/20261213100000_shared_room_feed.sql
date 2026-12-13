begin;

-- A single MVCC snapshot for all public first pages. No visitor argument and
-- no path from this function to the demo reset or any other write.
create function public.shared_room_feed(p_code text)
returns jsonb language sql stable security invoker set search_path='' as $$
  with room as (
    select * from public.rooms where code = upper(p_code)
  ), visible_surveys as (
    select s.*, max(s.closed_at) over () as latest_close,
      bool_or(s.status = 'live') over () as any_live
    from public.surveys s join room r on r.id = s.room_id
    where r.status <> 'prepared' and s.status in ('live', 'closed')
  )
  select jsonb_build_object(
    'readAt', extract(epoch from statement_timestamp()) * 1000,
    'room', jsonb_build_object(
      'code', r.code, 'name', r.name, 'status', r.status, 'cap', r.participant_cap,
      'moderated', r.moderated, 'opened_at', r.opened_at, 'closed_at', r.closed_at,
      'starts_at', r.starts_at, 'starts_tz', r.starts_tz,
      'here', coalesce(stats.here_now, 0), 'questionCount', coalesce(stats.question_count, 0),
      'branded', r.branding_enabled,
      'brand', case when r.branding_enabled then (
        select jsonb_build_object('scheme', b.scheme, 'color', b.color)
        from public.workspace_brand b where b.workspace_id = r.workspace_id and b.scheme <> 'askone'
      ) end,
      'logoKey', case when r.branding_enabled then (
        select l.key from public.workspace_logos l where l.workspace_id = r.workspace_id
      ) end
    ),
    'answeredCount', coalesce(stats.answered_count, 0),
    'feeds', case when r.status = 'prepared' then '{}'::jsonb else (
      select jsonb_object_agg(f.view || ':' || f.sort, (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', q.item->'id', 'body', q.item->'body', 'answer_body', q.item->'answer_body',
          'answered_at', q.item->'answered_at', 'status', q.item->'status', 'pinned', q.item->'pinned',
          'vote_count', q.item->'vote_count', 'created_at', q.item->'created_at',
          'display_name', q.item->'display_name', 'cursor', q.item->'cursor'
        ) order by q.position), '[]'::jsonb)
        from jsonb_array_elements(public.question_feed(r.id, null, false, f.sort, null, 50, f.view))
          with ordinality as q(item, position)
        where q.item->>'status' = case when f.view = 'active' then 'approved' else 'answered' end
      ))
      from (values ('active','top'), ('active','recent'), ('answered','top'), ('answered','recent')) f(view, sort)
    ) end,
    'surveys', coalesce((
      select jsonb_agg(
        jsonb_build_object('id', s.id, 'question', s.question, 'kind', s.kind,
          'mode', s.mode, 'status', s.status, 'resultsPublic', s.results_public)
        || case when s.kind = 'rating' then jsonb_build_object(
             'ratingMinLabel', s.rating_min_label, 'ratingMaxLabel', s.rating_max_label)
             else '{}'::jsonb end
        || case when s.status = 'closed' and s.correct_option_id is not null then
             jsonb_build_object('correctOptionId', s.correct_option_id) else '{}'::jsonb end
        || case when s.results_public then public.survey_results(s.id, r.id)
             when s.kind = 'word_cloud' then '{}'::jsonb
             else jsonb_build_object('options', (
               select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'position', o.position)
                 || case when s.kind = 'rating' then jsonb_build_object('score', o.score)
                         else '{}'::jsonb end order by o.position, o.id), '[]'::jsonb)
               from public.survey_options o where o.survey_id = s.id
             )) end
        order by s.launched_at, s.id
      )
      from visible_surveys s
      where s.status = 'live' or (not s.any_live and s.closed_at = s.latest_close and s.results_public)
    ), '[]'::jsonb)
  )
  from room r
  left join public.room_stats stats on stats.room_id = r.id and r.status <> 'prepared';
$$;

-- Retain the deployed participant snapshot and its disclosure rules. The
-- additional receipt IDs let the client annotate public rows and surveys it
-- encounters later, including rows outside its initial page.
create function public.participant_room_feed(
  p_code text, p_token_hash text default null, p_sort text default 'top',
  p_after jsonb default null, p_view text default 'active'
)
returns jsonb language sql stable security invoker set search_path='' as $$
  with snapshot as materialized (
    select public.public_room_snapshot(p_code, p_token_hash, p_sort, p_after, 50, p_view) as body
  )
  select body || jsonb_build_object(
    'readAt', extract(epoch from statement_timestamp()) * 1000,
    'mine', coalesce((select jsonb_agg(q.id) from public.questions q
      where q.room_id = p.room_id and q.participant_id = p.id
        and (q.status <> 'hidden' or q.moderation_source = 'ai')), '[]'::jsonb),
    'voted', coalesce((select jsonb_agg(v.question_id) from public.votes v
      join public.questions q on q.id = v.question_id
      where q.room_id = p.room_id and v.participant_id = p.id), '[]'::jsonb),
    'choices', coalesce((select jsonb_object_agg(a.survey_id, a.options) from (
      select survey_id, jsonb_agg(option_id order by option_id) as options
      from public.survey_answers where room_id = p.room_id and participant_id = p.id group by survey_id
    ) a), '{}'::jsonb),
    'clouds', coalesce((select jsonb_agg(a.survey_id) from public.survey_text_answers a
      where a.room_id = p.room_id and a.participant_id = p.id), '[]'::jsonb)
  )
  from snapshot
  left join public.rooms r on r.code = upper(p_code) and r.status <> 'prepared'
    and not (body->>'banned')::boolean
  left join public.participants p on p.room_id = r.id and p.token_hash = p_token_hash;
$$;

revoke all on function public.shared_room_feed(text) from public, anon, authenticated;
grant execute on function public.shared_room_feed(text) to service_role;
revoke all on function public.participant_room_feed(text,text,text,jsonb,text) from public, anon, authenticated;
grant execute on function public.participant_room_feed(text,text,text,jsonb,text) to service_role;

commit;
