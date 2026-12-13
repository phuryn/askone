-- One transaction: the Supabase CLI (3.x) adds none, and a partial apply
-- would leave this file half-applied with no ledger row.
begin;

-- The open/prepared member console needs survey management data alone.
-- Match room_report's survey projection, including the word-cloud moderation
-- rows the console displays. Leave the report's single-snapshot read intact.
create function public.room_surveys(p_room_id uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
  if not exists(select 1 from public.rooms where id=p_room_id) then
    raise exception 'room_not_found' using errcode='PT404';
  end if;
  return jsonb_build_object('surveys', (
    select coalesce(jsonb_agg(
      jsonb_build_object('id',s.id,'question',s.question,'mode',s.mode,'kind',s.kind,
        'correctOptionId',s.correct_option_id,'ratingMinLabel',s.rating_min_label,'ratingMaxLabel',s.rating_max_label,
        'launchedAt',s.launched_at,'closedAt',s.closed_at,'status',s.status,'position',s.position,'resultsPublic',s.results_public)
      || public.survey_results(s.id,p_room_id)
      || case when s.kind='word_cloud' then jsonb_build_object('submissions', (
        select coalesce(jsonb_agg(
          jsonb_build_object('participantId',a.participant_id,'text',a.body,'status',a.status)
          order by a.created_at,a.participant_id),'[]'::jsonb)
        from public.survey_text_answers a where a.survey_id=s.id
      )) else '{}'::jsonb end
      order by s.position,s.id),'[]'::jsonb)
    from public.surveys s where s.room_id=p_room_id
  ));
end; $$;

revoke all on function public.room_surveys(uuid) from public, anon, authenticated;
grant execute on function public.room_surveys(uuid) to service_role;

commit;
