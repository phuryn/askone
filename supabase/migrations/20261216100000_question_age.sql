begin;
set local lock_timeout = '3s';

-- answered_at is the comment save time in REST, MCP and CSV. Earlier answer
-- transitions cannot be reconstructed reliably from it.
alter table public.questions add column marked_answered_at timestamptz;

-- Mark unanswered leaves the previous clock dormant. Presenter Undo can
-- restore its status and original clock, including null for a legacy answer.
-- A deliberate new answer stamps a new clock, even without a comment.

create or replace function public.set_question_status(p_question_id uuid,p_room_id uuid,p_from text[],p_to text)
returns public.questions language plpgsql security invoker set search_path='' as $$
declare v_q public.questions;
begin
  if p_to not in ('pending','approved','hidden','answered') then raise exception 'invalid_status'; end if;
  perform 1 from public.rooms where id=p_room_id for share;
  update public.questions set status=p_to,pinned=case when p_to='approved' then pinned else false end,
    marked_answered_at=case when p_to='answered' and status<>'answered' then clock_timestamp()
      else marked_answered_at end,
    moderation_source='person',moderator_decided=true
    where id=p_question_id and room_id=p_room_id and status=any(p_from)
      and (status<>'hidden' or (status='hidden' and moderation_source='ai' and p_to='approved'))
    returning * into v_q;
  if not found then raise exception 'question_not_moderatable' using errcode='P0002'; end if;
  return v_q;
end; $$;

create or replace function public.save_question_answer(
  p_room_id uuid,p_question_id uuid,p_answer text,p_mark_answered boolean default false
) returns public.questions language plpgsql security invoker set search_path='' as $$
declare v_q public.questions; v_answer text := nullif(pg_catalog.btrim(p_answer),'');
begin
  if v_answer is not null and char_length(v_answer)>1000 then
    raise exception 'answer_too_long' using errcode='22001';
  end if;
  perform 1 from public.rooms where id=p_room_id for update;
  if not found then raise exception 'question_not_moderatable' using errcode='P0002'; end if;
  select * into v_q from public.questions where id=p_question_id and room_id=p_room_id for update;
  if not found or v_q.status='hidden' then
    raise exception 'question_not_moderatable' using errcode='P0002';
  end if;
  if v_q.status='pending' then
    raise exception 'question_not_commentable' using errcode='P0002';
  end if;
  update public.questions set
    answer_body=v_answer,
    answered_at=case when v_answer is null then null else clock_timestamp() end,
    marked_answered_at=case when p_mark_answered and status<>'answered' then clock_timestamp()
      else marked_answered_at end,
    status=case when p_mark_answered then 'answered' else status end,
    pinned=case when p_mark_answered then false else pinned end,
    moderator_decided=case when p_mark_answered then true else moderator_decided end
    where id=p_question_id returning * into v_q;
  return v_q;
end; $$;

create or replace function public.question_feed(
  p_room_id uuid,p_participant_id uuid default null,p_moderator boolean default false,
  p_sort text default 'top',p_after jsonb default null,p_limit integer default 50,p_view text default null
) returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if p_view is not null and (p_view not in ('active','queue','answered','ai_rejected')
    or (p_view in ('queue','ai_rejected') and p_moderator is not true)) then raise exception 'invalid_question_view'; end if;
  if p_sort='recent' then
    return (with ranked as (
      select q.*,0 as bucket,0 as pin_order,0 as score,(extract(epoch from q.created_at at time zone 'UTC'))*-1 as time_order
      from public.questions q where q.room_id=p_room_id and (case p_view
        when 'answered' then q.status='answered'
        when 'queue' then q.status in ('approved','pending')
        when 'ai_rejected' then q.status='hidden' and q.moderation_source='ai'
        when 'active' then q.status='approved' or (q.participant_id=p_participant_id and (q.status='pending' or q.status='hidden' and q.moderation_source='ai'))
        else q.status in ('approved','answered') or (q.status='pending' and (p_moderator or q.participant_id=p_participant_id)) end)
    ), page as (
      select * from ranked where p_after is null or (time_order,id)>((p_after->>'time')::numeric,(p_after->>'id')::uuid)
      order by time_order,id limit least(greatest(p_limit,1),250)+1
    ) select coalesce(jsonb_agg(jsonb_build_object('id',id,'body',body,'answer_body',answer_body,'answered_at',answered_at,
      'marked_answered_at',case when status='answered' then marked_answered_at end,
      'status',status,'moderation_source',moderation_source,'pinned',pinned,'vote_count',vote_count,'created_at',created_at,
      'display_name',(select display_name from public.participants p where p.id=page.participant_id),
      'mine',coalesce(participant_id=p_participant_id,false),
      'voted',exists(select 1 from public.votes v where v.question_id=page.id and v.participant_id=p_participant_id),
      'participant_id',case when p_moderator then participant_id else null end,
      'cursor',jsonb_build_object('bucket',bucket,'pin',pin_order,'score',score,'time',time_order::text,'id',id)) order by time_order,id),'[]'::jsonb) from page);
  else
    -- A pre-migration Top cursor for a waiting row used negative time.
    -- Restart that page so it cannot replay a boundary in the reversed queue.
    if p_moderator and p_view='queue' and p_sort='top'
      and (p_after->>'bucket')::integer=0 and (p_after->>'time')::numeric<0 then
      p_after := null;
    end if;
    return (with ranked as (
      select q.*,case when p_sort='faq' then case q.status when 'answered' then 0 when 'approved' then 1 else 2 end
        else case q.status when 'pending' then 0 when 'approved' then 1 else 2 end end as bucket,
        case when p_sort='faq' or waiting_oldest then 0 when q.pinned then 0 else 1 end as pin_order,
        case when waiting_oldest then 0 else -q.vote_count end as score,
        (extract(epoch from q.created_at at time zone 'UTC'))*
          (case when q.status='pending' and not waiting_oldest then -1 else 1 end) as time_order
      from public.questions q
      cross join lateral (select coalesce(p_moderator and p_view='queue' and p_sort='top'
        and q.status='pending',false) as waiting_oldest) ordering
      where q.room_id=p_room_id and (case p_view
        when 'answered' then q.status='answered'
        when 'queue' then q.status in ('approved','pending')
        when 'ai_rejected' then q.status='hidden' and q.moderation_source='ai'
        when 'active' then q.status='approved' or (q.participant_id=p_participant_id and (q.status='pending' or q.status='hidden' and q.moderation_source='ai'))
        else q.status in ('approved','answered') or (q.status='pending' and (p_moderator or q.participant_id=p_participant_id)) end)
    ), page as (
      select * from ranked where p_after is null or (bucket,pin_order,score,time_order,id)>
        ((p_after->>'bucket')::integer,(p_after->>'pin')::integer,(p_after->>'score')::integer,(p_after->>'time')::numeric,(p_after->>'id')::uuid)
      order by bucket,pin_order,score,time_order,id limit least(greatest(p_limit,1),250)+1
    ) select coalesce(jsonb_agg(jsonb_build_object('id',id,'body',body,'answer_body',answer_body,'answered_at',answered_at,
      'marked_answered_at',case when status='answered' then marked_answered_at end,
      'status',status,'moderation_source',moderation_source,'pinned',pinned,'vote_count',vote_count,'created_at',created_at,
      'display_name',(select display_name from public.participants p where p.id=page.participant_id),
      'mine',coalesce(participant_id=p_participant_id,false),
      'voted',exists(select 1 from public.votes v where v.question_id=page.id and v.participant_id=p_participant_id),
      'participant_id',case when p_moderator then participant_id else null end,
      'cursor',jsonb_build_object('bucket',bucket,'pin',pin_order,'score',score,'time',time_order::text,'id',id))
      order by bucket,pin_order,score,time_order,id),'[]'::jsonb) from page);
  end if;
end; $$;

create or replace function public.shared_room_feed(p_code text)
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
          'answered_at', q.item->'answered_at', 'marked_answered_at', q.item->'marked_answered_at',
          'status', q.item->'status', 'pinned', q.item->'pinned',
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

create or replace function public.zoom_host_panel(p_user_hash text,p_code text default null)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'room',jsonb_build_object('id',r.id,'code',r.code,'name',r.name,'status',r.status,
      'questionCount',(select count(*) from public.questions q where q.room_id=r.id)),
    'waitingCount',(select count(*) from public.questions q where q.room_id=r.id and q.status='pending'),
    'waiting',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'text',q.body,'byName',q.display_name,'createdAt',q.created_at)
      order by q.created_at,q.id) from (
        select q.id,q.body,q.created_at,p.display_name from public.questions q
          left join public.participants p on p.id=q.participant_id
          where q.room_id=r.id and q.status='pending' order by q.created_at,q.id limit 10
      ) q),'[]'::jsonb)
  ) from public.rooms r join public.workspaces w on w.id=r.workspace_id
    where w.kind='zoom' and w.zoom_user_hash=p_user_hash
      and ((p_code is null and r.status='open') or (p_code is not null and r.code=upper(p_code)))
    order by r.opened_at desc,r.id limit 1;
$$;

revoke all on function public.set_question_status(uuid,uuid,text[],text),
  public.save_question_answer(uuid,uuid,text,boolean),
  public.question_feed(uuid,uuid,boolean,text,jsonb,integer,text),
  public.shared_room_feed(text), public.zoom_host_panel(text,text) from public, anon, authenticated;
grant execute on function public.set_question_status(uuid,uuid,text[],text),
  public.save_question_answer(uuid,uuid,text,boolean),
  public.question_feed(uuid,uuid,boolean,text,jsonb,integer,text),
  public.shared_room_feed(text), public.zoom_host_panel(text,text) to service_role;

commit;
