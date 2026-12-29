import type { NextConfig } from "next";

const netlify = process.env.NETLIFY === "true";
const netlifyPreview = netlify && ["deploy-preview", "branch-deploy"].includes(process.env.CONTEXT ?? "");
const deployPrimeUrl = netlifyPreview ? process.env.DEPLOY_PRIME_URL : "";
if (netlifyPreview && !deployPrimeUrl?.startsWith("https://")) {
  throw new Error("DEPLOY_PRIME_URL must be the public HTTPS address of the Netlify preview or branch deploy.");
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  logging: { incomingRequests: { ignore: [/^\/api\/answer-stop(?:\/|$)/i] } },
  // Netlify only guarantees these values at build time. They identify the
  // platform and its exact preview origin in our server bundle.
  env: {
    NETLIFY: netlify ? "true" : "", DEPLOY_PRIME_URL: deployPrimeUrl ?? "",
    COMMIT_REF: process.env.COMMIT_REF ?? "",
  },
  serverExternalPackages: ["@sentry/node"],
  async headers() {
    // A hosted development deployment (`APP_ENVIRONMENT=development`, owner
    // `2026-12-04`) is a public copy of the product on development data, so no
    // page of it belongs in a search index. Read from `process.env`, not
    // `env()`: headers are compiled at build, which has no need to validate
    // the whole server environment. Crawlers stay allowed in `robots.ts` so
    // they can see this header.
    const development = process.env.APP_ENVIRONMENT === "development";
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      // On Netlify the edge supplies HSTS. Browsers process only the first
      // field, so the app must not compete with the edge (RFC 6797 § 8.1).
      ...(process.env.NETLIFY === "true" ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]),
      ...(development ? [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] : []),
    ] },
    { source: "/((?!embed(?:/|$)).*)", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
    { source: "/embed/:path*", headers: [
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
      { key: "X-XSS-Protection", value: "0" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ] },
    // A site-wide header can override the Route Handler in next start.
    { source: "/api/answer-stop/:path*", headers: [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ] },
    { source: "/r/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }];
  },
  // The documentation lives at `/docs`, beside `/docs/zoom` and `/docs/chatgpt`,
  // which listings already point at; `/documentation` is the address people are
  // given. Permanent (308), so search engines index `/docs`, and a guide's path
  // carries over. Next applies redirects before the proxy and the filesystem.
  async redirects() {
    return [
      { source: "/documentation", destination: "/docs", permanent: true },
      { source: "/documentation/:path*", destination: "/docs/:path*", permanent: true },
    ];
  },
  // No Next.js badge over the room. The overlay still reports real errors.
  devIndicators: false,
  // `next dev` otherwise appends its own block to AGENTS.md on every run.
  // That file is the agent's to manage (`AGENTS.md § 1.9`) — the one thing
  // worth keeping from the block is a line in § 1.8 instead.
  agentRules: false,
  // The e2e suite builds and serves from its own directory, so it never fights
  // a `next dev` you have open (Next refuses a second dev server in one repo).
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
};

export default nextConfig;
