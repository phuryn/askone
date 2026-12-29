# Environment variables

Generated from the runtime schema, environment examples, and reviewed descriptions.

| Variable | Requirement | Use |
| --- | --- | --- |
| `ANSWER_EMAIL_FROM` | Optional pair with ANSWER_POSTMARK_SERVER_TOKEN | Verified sender address for answer emails. |
| `ANSWER_FOLLOWS` | Optional | Set to on to show Answers by email in organization room creation and settings. Defaults to off. |
| `ANSWER_MAIL_TEST_ENABLED` | Optional | Fake answer delivery for local loopback tests only. |
| `ANSWER_POSTMARK_SERVER_TOKEN` | Optional pair with ANSWER_EMAIL_FROM | Postmark server token for answer emails. |
| `API_TOKEN_PEPPER` | Required | Generate an independent HMAC secret for workspace tokens and anonymous host identities. |
| `APP_ENVIRONMENT` | Optional | Marks a hosted development deployment. Allows mock invoices and the opt-in Zoom test host, and sends noindex headers. |
| `APP_URL` | Required | Public HTTPS origin for deployed sites, without credentials, path, query, or fragment. Used for room links, cookies, origin checks, and OAuth discovery. |
| `CHATGPT_PLUGIN_ANY_CALLER` | Optional | Enables local testing of the ChatGPT endpoint without the connector IP check. Accepted only on non-Netlify loopback. |
| `CHATGPT_PLUGIN_ENABLED` | Optional | Enables the anonymous ChatGPT plugin endpoint. |
| `CLERK_DELETION_NOTICE` | Optional | Show the updated deletion notice after verifying webhook delivery. Defaults to off. Keep self-service disabled. |
| `CLERK_SECRET_KEY` | Required | Clerk server key for session and OAuth verification, membership checks and deletion of empty organizations. |
| `CLERK_WEBHOOK_SIGNING_SECRET` | Optional | Signing secret for the Clerk deletion webhook. Blank refuses all deliveries. |
| `DEMO_ROOM_CODE` | Optional | Code of a demonstration room that may be reset and reseeded. |
| `EMAIL_FROM` | Optional pair with RESEND_API_KEY | Verified sender address for close-room email. |
| `GOOGLE_OAUTH_CLIENT_ID` | Optional | Google Identity Services web client ID for Meet sign-in. |
| `GOOGLE_SLIDES_OAUTH_CLIENT_ID` | Optional pair with GOOGLE_SLIDES_SERVICE_ACCOUNT_EMAIL | OAuth audience for Google Slides add-on user tokens. |
| `GOOGLE_SLIDES_SERVICE_ACCOUNT_EMAIL` | Optional pair with GOOGLE_SLIDES_OAUTH_CLIENT_ID | Service account email verified on Google Slides callbacks. |
| `INVOICE_SERVICE_KEY` | Required with an HTTPS invoice service | Server credential for the separately configured invoice service. |
| `INVOICE_SERVICE_URL` | Required | HTTPS base URL of an invoice service, off to run without invoices, or mock on local or hosted development. |
| `NEXT_PUBLIC_CLARITY_PROJECT_ID` | Optional | Public Microsoft Clarity identifier. Leave empty to disable analytics. |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Required | Clerk browser key for the same instance as the server key. |
| `NEXT_PUBLIC_LEGAL_CONTACT_EMAIL` | Optional | Public email address shown on legal and support content. |
| `NEXT_PUBLIC_MEET_PROJECT_NUMBER` | Optional | Public Google Cloud project number for the Meet add-on SDK. |
| `OPENAI_APPS_CHALLENGE` | Optional | Domain verification challenge served for the ChatGPT plugin. |
| `OPENROUTER_API_KEY` | Required | Server credential for screening questions, display names and word-cloud answers. Deployed sites require a real key. |
| `PARTICIPANT_COOKIE_SECRET` | Required | Generate an independent secret for participant and meeting-host cookies and email receipt hashing. |
| `RESEND_API_KEY` | Optional pair with EMAIL_FROM | Resend server key for close-room email. |
| `SENTRY_DSN` | Optional | Server errors only. Use a Sentry EU project DSN or leave empty. Check the processor, region and retention in your privacy policy before enabling. |
| `SENTRY_TEST_ENABLED` | Optional | Set to 1 only for a local loopback check of /diagnostics/fault with reporting on. |
| `SUPABASE_SECRET_KEY` | Required | Server-only Supabase secret key for the database project. |
| `SUPABASE_URL` | Required | API URL of the Supabase project or branch you run. |
| `TRUSTED_CLIENT_IP_HEADER` | Optional | Leave empty on Netlify. On other hosts, set cf-connecting-ip only when the origin is reachable solely through your authenticated Cloudflare edge. Without a trusted address, IP-dependent operations fail closed. |
| `ZOOM_CLIENT_SECRET` | Optional | Zoom app secret for verifying Zoom meeting contexts. |
| `ZOOM_TEST_HOST_ENABLED` | Optional | Enables a shared test host in the Zoom embed on local loopback or hosted development. Leave off in production. |
| `COMMIT_REF` | Platform supplied | Netlify build revision for server error reports. |
| `CONTEXT` | Platform supplied | Netlify build context. Identifies branch deploys and deploy previews. |
| `DEPLOY_PRIME_URL` | Platform supplied | Netlify's primary HTTPS address for a branch deploy or deploy preview. |
| `NETLIFY` | Platform supplied | Netlify build marker. Next.js carries it into the server bundle. Never set it on another host: it makes the app trust Netlify's client IP header. |
| `NEXT_DIST_DIR` | Platform supplied | Optional Next.js build output directory override. |
| `NODE_ENV` | Platform supplied | Node and Next.js execution mode. |
| `NODE_VERSION` | Platform supplied | Selects the Node runtime in the supplied Netlify build configuration. |
| `URL` | Platform supplied | Optional hosting origin fallback for site metadata. |
