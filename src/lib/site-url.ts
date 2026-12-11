/* The app's own public address, for the places that need it absolute:
   `metadataBase`, `robots.txt`, `sitemap.xml`.

   Browser links and mutations use the validated deployment origin in
   `request.ts`. Static metadata also renders during builds with a partial
   environment, so this helper keeps its build-time fallbacks.

   The order matters:
   - `APP_URL` is ours, and the one to set (`docs/variables.md`).
   - `URL` is Netlify's, set at build time to the site's primary address. It is
     the fallback because a deploy that forgot `APP_URL` would otherwise emit
     `og:image` and `sitemap.xml` pointing at localhost — links that resolve to
     nothing on every machine but the one that built them. (`2026-09-04`.)
   - localhost is for `next build` on a laptop, and nowhere else. */
export function siteUrl(): URL {
  return new URL(process.env.APP_URL || process.env.URL || "http://localhost:3000");
}

/** The bare host, for prose a reader types or reads: `askone.org` in
 *  production, the configured host on a development site. */
export function siteHost(): string {
  return siteUrl().host;
}
