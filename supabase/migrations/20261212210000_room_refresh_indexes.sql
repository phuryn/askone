-- One transaction: the Supabase CLI (3.x) adds none, and a partial apply
-- would leave this file half-applied with no ledger row.
begin;

-- Report engagement looks up text answers by room, independently of survey.
create index survey_text_answers_room_idx on public.survey_text_answers(room_id);

-- Deleting a source room clears this foreign key on surviving duplicates.
create index rooms_duplicated_from_idx on public.rooms(duplicated_from) where duplicated_from is not null;

-- The organization purge's index (rooms_closed_purge_after_idx) comes with
-- its health probe in 20261212200100.

-- The anonymous expiry job locks these workspaces in id order.
create index workspaces_zoom_id_idx on public.workspaces(id) where kind='zoom';

commit;
