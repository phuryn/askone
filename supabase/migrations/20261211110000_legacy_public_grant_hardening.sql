-- Legacy public grant hardening (docs/BACKLOG.md#legacy-public-grant-hardening, owner's call 2026-12-11).
--
-- Before this, eight pre-011 tables, the room_stats view and six pre-011 functions kept the
-- browser roles' grants, and only deny-all RLS (zero policies) and invoker security stood
-- between a publishable key and the rows. Nothing in the app uses those grants: the server is
-- the only database client and holds the secret key (AGENTS.md § 1.4). After this migration a
-- browser key is refused at the grant layer (42501) before RLS is consulted; RLS stays on with
-- zero policies as the second layer.
--
-- The narrow design, exactly: it revokes from public, anon and authenticated only, so
-- service_role keeps its own grants (read on development before writing this: service_role
-- holds a direct EXECUTE on every public function and SELECT on every relation, none through
-- PUBLIC; no extension lives in public; every public function is owned by postgres).
--
-- Default privileges: only postgres's schema-local defaults change. A schema-local revoke cannot
-- cancel PostgreSQL's built-in global PUBLIC EXECUTE on new functions, so every new function
-- still revokes explicitly, as the 011 migrations do. supabase_admin's defaults and global
-- defaults are deliberately untouched (the broad version was rejected: BACKLOG).

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on tables from public, anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on functions from public, anon, authenticated;
