begin;
set local lock_timeout = '5s';

create or replace function public.set_vote(p_question_id uuid,p_participant_id uuid,p_voted boolean)
returns table(votes integer,voted boolean) language plpgsql security invoker set search_path = '' as $$
declare v_room uuid; v_p public.participants; v_q public.questions; v_changed integer; v_limit integer;
begin
  if p_voted is null then raise exception 'invalid_vote'; end if;
  select room_id into v_room from public.questions where id=p_question_id;
  v_p := public.lock_participant(v_room,p_participant_id);
  select * into v_q from public.questions
    where id=p_question_id and room_id=v_room and session_id=v_p.session_id
      and (status='approved' or (status='pending' and participant_id=p_participant_id)) for update;
  if not found then raise exception 'question_not_in_room' using errcode='P0002'; end if;
  if p_voted then
    -- lock_participant serializes the same visitor across different questions
    -- and holds the room for share against settings and session changes.
    -- Both cast_vote and toggle_vote delegate here. Replaying a vote at or
    -- above the limit is still a success, even after the host lowers it.
    select vote_limit into v_limit from public.rooms where id=v_room;
    if v_limit is not null and not exists (
      select 1 from public.votes where question_id=p_question_id and participant_id=p_participant_id
    ) then
      if (select s.open_vote_count from public.participant_session_votes(v_room,p_participant_id) s) >= v_limit then
        raise exception 'vote_limit_reached' using errcode='PT409';
      end if;
    end if;
    insert into public.votes(question_id,participant_id) values(p_question_id,p_participant_id) on conflict do nothing;
    get diagnostics v_changed = row_count;
  else
    delete from public.votes where question_id=p_question_id and participant_id=p_participant_id;
    get diagnostics v_changed = row_count;
    v_changed := -v_changed;
  end if;
  if v_changed <> 0 then
    update public.questions set vote_count=vote_count+v_changed where id=p_question_id returning * into v_q;
  end if;
  return query select v_q.vote_count,p_voted;
end; $$;

revoke all on function public.set_vote(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.set_vote(uuid,uuid,boolean) to service_role;

commit;
