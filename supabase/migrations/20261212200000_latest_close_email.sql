-- One transaction: the Supabase CLI (3.x) adds none, and a partial apply
-- would leave this file half-applied with no ledger row.
begin;

-- Serialize the trim with old close writers and question deletions. The
-- triggers also cover statements from old app instances after this commits.
set local lock_timeout = '5s';
lock table public.questions in share row exclusive mode;
alter table public.close_emails add column snapshot_revision integer not null default 0;

with ranked as (
  select id, row_number() over (partition by room_id order by closed_at desc) as position
    from public.close_emails
)
delete from public.close_emails e using ranked
  where e.id = ranked.id and ranked.position > 1;
alter table public.close_emails drop constraint close_emails_room_id_closed_at_key;
alter table public.close_emails add constraint close_emails_room_id_key unique (room_id);

-- A close holds the room lock before it reaches this insert. Removing the
-- previous row gives each close a fresh receipt ID and delivery key.
create function public.replace_close_email()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.close_emails where room_id = new.room_id and closed_at is distinct from new.closed_at;
  return new;
end; $$;

create trigger replace_close_email before insert on public.close_emails
  for each row execute function public.replace_close_email();

create function public.scrub_unsent_close_email(p_room_id uuid)
returns void language sql security invoker set search_path = '' as $$
  with retained as (
    select e.id, coalesce((
      select jsonb_agg(entry.item order by entry.position)
      from jsonb_array_elements(e.questions) with ordinality as entry(item, position)
      where case when entry.item ? 'question_id' then exists (
        select 1 from public.questions q
          where q.id = (entry.item->>'question_id')::uuid and q.room_id = e.room_id
      ) else exists (
        -- Older receipts have neither a question nor a participant ID.
        select 1 from public.questions q where q.room_id = e.room_id
          and q.created_at = (entry.item->>'created_at')::timestamptz and q.body = entry.item->>'body'
      ) end
    ), '[]'::jsonb) as questions
    from public.close_emails e where e.room_id = p_room_id and e.status <> 'sent'
  )
  update public.close_emails e set questions = r.questions, snapshot_revision = e.snapshot_revision + 1
    from retained r where e.id = r.id and e.status <> 'sent' and e.questions is distinct from r.questions;
$$;

create function public.scrub_deleted_questions_from_close_email()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  perform public.scrub_unsent_close_email(r.id) from public.rooms r
    where r.id in (select d.room_id from deleted_questions d);
  return null;
end; $$;

create trigger scrub_deleted_questions_from_close_email after delete on public.questions
  referencing old table as deleted_questions
  for each statement execute function public.scrub_deleted_questions_from_close_email();

-- Remove questions that were permanently deleted before this migration.
do $$
begin
  perform public.scrub_unsent_close_email(room_id) from public.close_emails where status <> 'sent';
end; $$;

create or replace function public.close_room(p_room_id uuid,p_recipient_hash text)
returns public.close_emails language plpgsql security invoker set search_path='' as $$
declare v_room public.rooms; v_mail public.close_emails; v_now timestamptz;
begin
  select * into v_room from public.rooms where id=p_room_id for update;
  if not found then raise exception 'room_not_found'; end if;
  if v_room.status='prepared' then raise exception 'room_not_open' using errcode='P0002'; end if;
  if v_room.status='open' then
    v_now := clock_timestamp();
    update public.rooms set status='closed',closed_at=v_now,purge_after=v_now+interval '30 days'
      where id=p_room_id returning * into v_room;
    update public.surveys set status='closed',closed_at=v_now where room_id=p_room_id and status='live';
    if p_recipient_hash is null then
      delete from public.close_emails where room_id=p_room_id;
    end if;
  end if;
  if p_recipient_hash is null then return null; end if;
  select * into v_mail from public.close_emails where room_id=p_room_id and closed_at=v_room.closed_at;
  if found then return v_mail; end if;
  insert into public.close_emails(room_id,closed_at,recipient_hash,room_name,questions)
    select v_room.id,v_room.closed_at,p_recipient_hash,v_room.name,
      coalesce((select jsonb_agg(jsonb_build_object(
        'question_id',q.id,'body',q.body,'answer_body',q.answer_body,'answered_at',q.answered_at,
        'display_name',p.display_name,'status',q.status,'vote_count',q.vote_count,
        'pinned',q.pinned,'created_at',q.created_at) order by q.created_at,q.id)
        from public.questions q left join public.participants p on p.id=q.participant_id
        where q.room_id=p_room_id and q.status in ('pending','approved','answered')),'[]'::jsonb)
    returning * into v_mail;
  return v_mail;
end; $$;

-- Match the receipt version used to prepare the CSV. The default keeps the
-- old caller working through promotion for receipts that have never changed.
drop function public.claim_close_email(uuid,text,text);
create function public.claim_close_email(
  p_email_id uuid,p_recipient_hash text,p_payload_hash text,p_snapshot_revision integer default 0
)
returns public.close_emails language plpgsql security invoker set search_path = '' as $$
declare v_mail public.close_emails;
begin
  select * into v_mail from public.close_emails
  where id=p_email_id and recipient_hash=p_recipient_hash and status <> 'sent'
    and (lease_until is null or lease_until < clock_timestamp())
    and (first_attempt_at is null or first_attempt_at > clock_timestamp()-interval '23 hours') for update;
  if not found then return null; end if;
  if v_mail.snapshot_revision is distinct from p_snapshot_revision then raise exception 'email_snapshot_changed'; end if;
  if p_payload_hash is null or p_payload_hash !~ '^[a-f0-9]{64}$' then raise exception 'invalid_payload_hash'; end if;
  if v_mail.payload_hash is not null and v_mail.payload_hash <> p_payload_hash then raise exception 'email_payload_changed'; end if;
  update public.close_emails set status='sending',payload_hash=p_payload_hash,
    first_attempt_at=coalesce(first_attempt_at,clock_timestamp()),lease_until=clock_timestamp()+interval '60 seconds'
    where id=p_email_id returning * into v_mail;
  return v_mail;
end; $$;

revoke all on function public.replace_close_email() from public, anon, authenticated;
revoke all on function public.scrub_unsent_close_email(uuid) from public, anon, authenticated;
revoke all on function public.scrub_deleted_questions_from_close_email() from public, anon, authenticated;
revoke all on function public.close_room(uuid,text) from public, anon, authenticated;
revoke all on function public.claim_close_email(uuid,text,text,integer) from public, anon, authenticated;
grant execute on function public.replace_close_email() to service_role;
grant execute on function public.scrub_unsent_close_email(uuid) to service_role;
grant execute on function public.scrub_deleted_questions_from_close_email() to service_role;
grant execute on function public.close_room(uuid,text) to service_role;
grant execute on function public.claim_close_email(uuid,text,text,integer) to service_role;

commit;
