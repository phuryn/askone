-- Release 2: count sign-ups that land on /lean-coffee under that page.
-- The app's list of public landing paths (`PUBLIC_PATHS`, src/lib/signup-source.ts)
-- gained /lean-coffee; this check refused it, and create_organization_workspace
-- catches the refusal, so such a sign-up was created but never counted.
-- tests/unit/signup-source-paths.test.ts keeps the two lists equal.
-- Supabase CLI 3.x runs a file without a transaction, so it opens its own.
begin;

alter table public.signup_source_daily_totals
  drop constraint signup_source_daily_totals_landing_path_check;

alter table public.signup_source_daily_totals
  add constraint signup_source_daily_totals_landing_path_check check (landing_path in (
    '', 'other', '/', '/about', '/ai-moderation', '/brand', '/chatgpt', '/claude',
    '/custom-branding', '/google-meet', '/google-slides', '/lean-coffee', '/live-qa', '/mcp',
    '/mentimeter-alternative', '/polls', '/pricing', '/privacy', '/slido-alternative',
    '/support', '/terms', '/zoom', '/docs', '/docs/answers-by-email', '/docs/branding',
    '/docs/chatgpt', '/docs/claude', '/docs/close-a-room', '/docs/invite-participants',
    '/docs/mcp', '/docs/meet', '/docs/moderation', '/docs/open-a-room',
    '/docs/publish-a-survey', '/docs/slides', '/docs/survey-results', '/docs/zoom'
  ));

commit;
