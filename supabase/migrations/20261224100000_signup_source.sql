begin;

create table public.signup_source_daily_totals (
  day date not null,
  origin text not null check (origin in ('web', 'mcp_oauth')),
  utm_source text not null check (utm_source = '' or utm_source collate "C" ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
  utm_medium text not null check (utm_medium = '' or utm_medium collate "C" ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
  utm_campaign text not null check (utm_campaign = '' or utm_campaign collate "C" ~ '^[a-z0-9][a-z0-9._-]{0,63}$'),
  referrer_domain text not null check (
    referrer_domain in ('', 'other') or (
      char_length(referrer_domain) <= 253
      and referrer_domain collate "C" ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'
      and referrer_domain !~ '^(www\.)'
      and referrer_domain !~ '(^|\.)askone\.org$'
      and referrer_domain !~ '(^|\.|--)askone(-dev)?\.netlify\.app$'
      and referrer_domain !~ '^[0-9.]+$'
    )
  ),
  landing_path text not null check (landing_path in (
    '', 'other', '/', '/about', '/ai-moderation', '/brand', '/chatgpt', '/claude',
    '/custom-branding', '/google-meet', '/google-slides', '/live-qa', '/mcp',
    '/mentimeter-alternative', '/polls', '/pricing', '/privacy', '/slido-alternative',
    '/support', '/terms', '/zoom', '/docs', '/docs/answers-by-email', '/docs/branding',
    '/docs/chatgpt', '/docs/claude', '/docs/close-a-room', '/docs/invite-participants',
    '/docs/mcp', '/docs/meet', '/docs/moderation', '/docs/open-a-room',
    '/docs/publish-a-survey', '/docs/slides', '/docs/survey-results', '/docs/zoom'
  )),
  count bigint not null check (count > 0),
  primary key (day, origin, utm_source, utm_medium, utm_campaign, referrer_domain, landing_path),
  check (origin = 'web' or (utm_source = '' and utm_medium = '' and utm_campaign = '' and referrer_domain = '' and landing_path = '')),
  check ((utm_source = '' and utm_medium = '' and utm_campaign = '' and referrer_domain = '') = (landing_path = ''))
);
alter table public.signup_source_daily_totals enable row level security;
revoke all on table public.signup_source_daily_totals from public, anon, authenticated;
grant select, insert, update, delete on table public.signup_source_daily_totals to service_role;

-- A successful insert is the event. A unique-index loser cannot increment
-- the totals. Counting never blocks a sign-up: an error updating the totals
-- (a value the checks refuse, say) is caught in its own subtransaction, the
-- workspace stays created and only that one count is lost.
create function public.create_organization_workspace(
  p_org_id text, p_origin text, p_utm_source text, p_utm_medium text,
  p_utm_campaign text, p_referrer_domain text, p_landing_path text
)
returns public.workspaces language plpgsql security invoker set search_path = '' as $$
declare v_workspace public.workspaces;
begin
  insert into public.workspaces(kind, clerk_org_id, creation_origin)
    values ('organization', p_org_id, p_origin)
    returning * into v_workspace;

  begin
    insert into public.signup_source_daily_totals as existing
      (day, origin, utm_source, utm_medium, utm_campaign, referrer_domain, landing_path, count)
      values ((v_workspace.created_at at time zone 'UTC')::date, p_origin,
        p_utm_source, p_utm_medium, p_utm_campaign, p_referrer_domain, p_landing_path, 1)
    on conflict (day, origin, utm_source, utm_medium, utm_campaign, referrer_domain, landing_path)
      do update set count = existing.count + 1;
  exception when others then
    raise warning 'signup_source_daily_totals: not counted (%)', sqlstate;
  end;

  return v_workspace;
end; $$;

revoke all on function public.create_organization_workspace(text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.create_organization_workspace(text,text,text,text,text,text,text) to service_role;

commit;
