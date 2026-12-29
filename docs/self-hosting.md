# Self-hosting AskOne

Start with a browser room. Zoom, Google Meet, Google Slides and ChatGPT each need their own provider setup.

## What you need

- Node.js 22, the version in the supplied Netlify configuration, and npm.
- A Supabase project that supports `pg_cron`, plus the [Supabase CLI](https://supabase.com/docs/reference/cli/supabase-db-push). The app uses Supabase's Data API, so keep it enabled.
- A Clerk application for host accounts and an OpenRouter API key for screening questions, display names and word-cloud answers.
- For a deployment, a public HTTPS origin and a host that runs Next.js on Node. A static site host cannot run the server routes.

## Database

From the repository root, apply the migrations to a fresh Supabase project. Set `DATABASE_URL` in your shell to that project's Postgres connection string with the password percent-encoded if needed. Use a direct connection or the session pooler on an IPv4-only network. Keep the connection string private.

```sh
supabase db push --db-url "$DATABASE_URL"
supabase migration list --db-url "$DATABASE_URL"
```

The migrations in [`supabase/migrations/`](../supabase/migrations/) install a `pg_cron` job that runs every 15 minutes. It closes temporary integration rooms 48 hours after they open and deletes them seven days after they close. It also clears expired handoff tickets and Meet sign-in records, old counters, job receipts and API/MCP logs older than 13 months. Organization rooms have no automatic purge job.

## Clerk

Enable Organizations with **Membership required** and require an active organization. Let users create an organization or join by invitation. Keep `org:admin` as the creator role and configure **Moderator** with key `org:moderator` as the default member role. A signed-in host needs an active organization even if they're its only member. [Clerk organization settings](https://clerk.com/docs/guides/organizations/configure).

AskOne maps the verified Clerk role to permissions in [`src/lib/authz.ts`](../src/lib/authz.ts). Configure the roles in Clerk. The permission keys in this table are defined in the app.

| Role | AskOne permissions |
| --- | --- |
| Admin (`org:admin`) | `room:read`, `question:moderate`, `participant:ban`, `survey:manage`, `room:manage`, `billing:manage`, `token:manage` |
| Moderator (`org:moderator`) | `room:read`, `question:moderate`, `participant:ban`, `survey:manage` |

For Clerk's own organization screens, give Moderator `org:sys_memberships:read` and reserve `org:sys_billing:read` and `org:sys_billing:manage` for Admin. If you ask for legal consent at sign-up, set the links to your own terms and privacy notice.

Keep admin organization deletion and account self-deletion off for new and existing records. Handle requests directly. Subscribe `/api/webhooks/clerk` to `user.deleted`, `organization.deleted` and `organizationMembership.deleted`. Set the endpoint's `CLERK_WEBHOOK_SIGNING_SECRET` on your server. Test a disposable sole member in development. Confirm the organization, workspace and room disappear. This permanently deletes data and can delete empty organizations through Clerk. Verify your billing and backup arrangements. Before publishing, adapt both privacy revisions to your own retention policy. The hosted service’s private contract export is excluded. Set `CLERK_DELETION_NOTICE=on` only after verifying delivery. It changes the legal text only.

Without Clerk Billing features, an organization workspace gets three active rooms at a time (open, or set to open by itself), 100 participants per room, a daily allowance of 1,000 AI question classifications (UTC) and the standard AskOne appearance. To change those entitlements, attach the exact feature slugs to an **organization** plan. Each works independently.

| Feature slug | Effect |
| --- | --- |
| `rooms_10` | 10 active rooms at a time |
| `participants_1000` | 1,000 participants per room |
| `branding` | Workspace logo and colours on rooms, plus the saved palette on member pages |
| `ai_questions_10000` | 10,000 AI question classifications per UTC day |

## First run

Run `npm ci` and copy [`.env.example`](../.env.example) to `.env`. Leave `APP_URL=http://localhost:3000` and `INVOICE_SERVICE_URL=mock` for this local run. Fill in `SUPABASE_URL` and the server-only `SUPABASE_SECRET_KEY`, the two Clerk keys (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`) from the same instance, and `OPENROUTER_API_KEY`.

Generate two independent secrets for `PARTICIPANT_COOKIE_SECRET` and `API_TOKEN_PEPPER`. Run this command once for each value.

```sh
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

Run `npm run dev`, open `http://localhost:3000`, sign in, and open a room. Try the join link in a separate browser session. Keep `.env` out of Git. The [environment reference](environment.md) lists the remaining settings.

## Deploy

Set `APP_URL` to your public HTTPS origin and supply your deployment's own Clerk keys, Supabase settings and OpenRouter key. Set the `NEXT_PUBLIC_` values before building. The build downloads fonts. Keep `APP_ENVIRONMENT`, `ZOOM_TEST_HOST_ENABLED` and `CHATGPT_PLUGIN_ANY_CALLER` unset or off in production.

On Netlify, use [`netlify.toml`](../netlify.toml) and leave `TRUSTED_CLIENT_IP_HEADER` empty. AskOne uses Netlify's validated `x-nf-client-connection-ip` header. It recognises Netlify only by the `NETLIFY=true` marker that Netlify's build sets and `next.config.ts` carries into the bundle, so build on Netlify: a bundle built elsewhere is treated as another Node host. The supplied edge rules allow 600 POSTs per minute on `/r/*` and `/embed/*` and 60 on the rest of the browser surface, per IP and domain. The 60-request rule excludes `/api/*`. Netlify adds HSTS at the edge.

On another Node host, build with `npm ci` and `npm run build`, then serve with `npm start` behind HTTPS. Pass the public host through to Next.js as `Host` or have your TLS proxy set `X-Forwarded-Host` to that host. Next.js sets HSTS. The Netlify edge rules run only on Netlify. Set `TRUSTED_CLIENT_IP_HEADER=cf-connecting-ip` only if the origin accepts traffic solely through your authenticated Cloudflare edge. Without a trusted client address, browser starts from Zoom and Meet and ChatGPT tool calls are refused.

## Integrations

Register your own apps with Zoom, Google and OpenAI. AskOne's marketplace and directory listings point to the hosted service on `askone.org`.

| Integration | Setup |
| --- | --- |
| Zoom | Register a Zoom App with Home `/embed/zoom` and OAuth redirect `/embed/zoom/install` on your origin. Allowlist the domain and set `ZOOM_CLIENT_SECRET`. Without it, real Zoom host sign-in is off. |
| Google Meet | Register a [Meet add-on](https://developers.google.com/workspace/meet/add-ons/guides/deploy-add-on) with side panel `/embed/meet`. Set `NEXT_PUBLIC_MEET_PROJECT_NUMBER` for the SDK and `GOOGLE_OAUTH_CLIENT_ID` for Google sign-in. Add your origin to that web client's authorized JavaScript origins. The SDK and host sign-in each stay off without their setting. |
| Google Slides | Set up a [Workspace add-on with an HTTP endpoint](https://developers.google.com/workspace/add-ons/guides/alternate-runtimes), using `/api/slides/events` at your origin for callbacks. Set `GOOGLE_SLIDES_OAUTH_CLIENT_ID` and `GOOGLE_SLIDES_SERVICE_ACCOUNT_EMAIL` together. Both empty disables the add-on. Inserting a join slide uses a `drive.file` grant for that deck. |
| ChatGPT | Register your app with `/api/chatgpt/mcp` as its MCP endpoint, set `CHATGPT_PLUGIN_ENABLED=1`, and set `OPENAI_APPS_CHALLENGE` when verifying your domain. The endpoint is off by default. Tool calls require a verified address in OpenAI's connector ranges and a ChatGPT user subject. |
| Host MCP OAuth | In Clerk, enable OAuth client onboarding (CIMD, and DCR for clients that need it), PKCE, JWT access tokens and Include Audience. Use `openid`, `profile`, `email` and `user:org:read` as default scopes. The audience must be the full `APP_URL` origin plus `/api/mcp`. Sign-in needs a current Admin in the selected organization. Without the OAuth setup, use an organization API token for MCP or REST. |
| Close-room email | Set `RESEND_API_KEY` and `EMAIL_FROM` with a verified sender. Leave both empty to turn delivery off. |
| Microsoft Clarity | Leave `NEXT_PUBLIC_CLARITY_PROJECT_ID` empty to keep analytics off. To use Clarity, set your project's ID and turn cookies off in its settings. The app denies both storage consents and masks page text. |
| Demo room | Open a room you intend to use for demos, then set `DEMO_ROOM_CODE` to its code. Visits can reset and reseed that room after six hours while it stays open. Leave the setting empty to skip demo behavior. |
| Invoices | Set `INVOICE_SERVICE_URL=off` and leave `INVOICE_SERVICE_KEY` empty: the Invoices page disappears from the organization profile, and invoice links return 404. An empty value is a configuration error, so this has to be explicit. AskOne's own invoice service is outside this repository; to issue invoices, implement the contract used by the [invoice client](../src/lib/invoices/service.ts) and set its HTTPS URL and key. The in-memory `mock` is for loopback or hosted development only. |

## Before inviting people

The app still displays AskOne's name and artwork. Unbranded audience rooms and the projector show offers for the hosted service, and public pages link to AskOne's support, status and integration listings. The bundled `/terms` and `/privacy` describe the hosted operator and its providers. A different operator needs its own branding, notices and support links. See the [brand terms](../TRADEMARK.md).

If you run a modified version over a network, offer its users the corresponding source as described in [section 13 of the AGPL](../LICENSE).
