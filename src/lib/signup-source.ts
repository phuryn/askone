import { LEAN_COFFEE } from "./room-discussion";

/** Bounded acquisition labels. Empty fields represent unknown values. */
export type SignupSource = {
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  referrer_domain: string;
  landing_path: string;
};

export const UNKNOWN_SIGNUP_SOURCE: SignupSource = {
  utm_source: "", utm_medium: "", utm_campaign: "", referrer_domain: "", landing_path: "",
};

export const SIGNUP_SOURCE_HEADER = "x-askone-signup-source";

export const PUBLIC_PATHS: ReadonlySet<string> = new Set([
  "/", "/about", "/ai-moderation", "/brand", "/chatgpt", "/claude",
  "/custom-branding", "/google-meet", "/google-slides", "/lean-coffee", "/live-qa", "/mcp",
  "/mentimeter-alternative", "/polls", "/pricing", "/privacy", "/slido-alternative",
  "/support", "/terms", "/zoom", "/docs", "/docs/answers-by-email", "/docs/branding",
  "/docs/chatgpt", "/docs/claude", "/docs/close-a-room", "/docs/invite-participants",
  "/docs/mcp", "/docs/meet", "/docs/moderation", "/docs/open-a-room",
  "/docs/publish-a-survey", "/docs/slides", "/docs/survey-results", "/docs/zoom",
]);

/** Shapes a sender uses to tell one recipient from another, not one campaign
 *  from another: six or more digits in a row, the start of a UUID, or twelve
 *  or more hex characters in a row mixing digits and letters. Such a label
 *  counts as `other`, so the totals hold campaign names, never a per-recipient
 *  token. A tag that is a person's name cannot be told from a campaign's and
 *  is counted as written. */
function looksLikeRecipientToken(value: string): boolean {
  if (/\d{6,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/.test(value)) return true;
  return (value.match(/[0-9a-f]{12,}/g) ?? []).some(run => /\d/.test(run) && /[a-f]/.test(run));
}

function campaignLabel(raw: string | null): string {
  const value = raw?.trim().toLowerCase() ?? "";
  if (!value) return "";
  return /^[a-z0-9][a-z0-9._-]{0,63}$/.test(value) && !looksLikeRecipientToken(value) ? value : "other";
}

function referringDomain(raw: string, ownHost = ""): string {
  const host = raw.trim().toLowerCase().replace(/\.$/, "").replace(/^(www\.)+/, "");
  const own = ownHost.toLowerCase().replace(/\.$/, "").replace(/^(www\.)+/, "");
  if (!host || host === own || host === "localhost" || host === "127.0.0.1" || host === "[::1]" ||
      /(^|\.)askone\.org$/.test(host) ||
      /(^|\.|--)askone(-dev)?\.netlify\.app$/.test(host)) return "";
  if (host.length > 253 || /^[0-9.]+$/.test(host) ||
      !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(host)) return "other";
  return host;
}

function referrerDomain(referrer: string, ownHost: string): string {
  if (!referrer.trim()) return "";
  try {
    const url = new URL(referrer);
    if (url.protocol === "https:" || url.protocol === "http:") return referringDomain(url.hostname, ownHost);
  } catch {
    // A malformed referring address has one bounded bucket.
  }
  return "other";
}

function sourceWithLanding(source: Omit<SignupSource, "landing_path">, path: string): SignupSource | null {
  if (!Object.values(source).some(Boolean)) return null;
  const landing = path.trim().toLowerCase();
  return { ...source, landing_path: PUBLIC_PATHS.has(landing) ? landing : "other" };
}

/** Called once per public document, using only the initial URL and referrer. */
export function readLandingSource(search: string, referrer: string, path: string, ownHost: string): SignupSource | null {
  const query = new URLSearchParams(search);
  return sourceWithLanding({
    utm_source: campaignLabel(query.get("utm_source")),
    utm_medium: campaignLabel(query.get("utm_medium")),
    utm_campaign: campaignLabel(query.get("utm_campaign")),
    referrer_domain: referrerDomain(referrer, ownHost),
  }, path);
}

/** The return URL has its own fields, separate from the public campaign URL. */
export function signupSourceQuery(source: SignupSource): string {
  const query = new URLSearchParams();
  for (const [field, value] of Object.entries(source)) {
    if (value) query.set(`signup_${field}`, value);
  }
  return query.toString();
}

/** Revalidate the untrusted return address (and the internal request header). */
export function readSignupSource(query: URLSearchParams, ownHost = ""): SignupSource | null {
  return sourceWithLanding({
    utm_source: campaignLabel(query.get("signup_utm_source")),
    utm_medium: campaignLabel(query.get("signup_utm_medium")),
    utm_campaign: campaignLabel(query.get("signup_utm_campaign")),
    referrer_domain: referringDomain(query.get("signup_referrer_domain") ?? "", ownHost),
  }, query.get("signup_landing_path") ?? "");
}

/** The preset goes straight to Rooms so a member never visits an auth form. */
export function signupHref(href: string, source: SignupSource | null): string {
  if (!source) return href;
  if (href === LEAN_COFFEE.href) return `${href}&${signupSourceQuery(source)}`;
  if (href !== "/sign-up") return href;
  return `/sign-up?${new URLSearchParams({ redirect_url: `/rooms?${signupSourceQuery(source)}` })}`;
}

/** Whether `/rooms` still carries the return address's `signup_*` fields. */
export function hasSignupSource(query: Record<string, string | string[] | undefined>): boolean {
  return Object.keys(query).some(key => key.startsWith("signup_"));
}

/** `/rooms` with its own parameters only (`after`, `new`, the Lean Coffee preset), never `signup_*`.
 *
 *  Never a bare `/rooms`: Netlify completes a redirect target that has no
 *  query with the incoming one (K9, `2026-09-22`; re-read `2026-12-24`:
 *  `/rooms/settings?probe=1` answers `Location: /rooms?probe=1`), which would
 *  put the `signup_*` fields back and redirect forever. `welcome=1` is a fixed
 *  marker with no behaviour, as `picker=1` is for the embeds. */
export function withoutSignupSource(query: Record<string, string | string[] | undefined>): string {
  const kept = new URLSearchParams();
  for (const key of ["after", "new"] as const) {
    const value = query[key];
    if (typeof value === "string") kept.set(key, value);
  }
  if (query.new === "1" && query.preset === "lean-coffee") kept.set("preset", query.preset);
  if (!kept.toString()) kept.set("welcome", "1");
  return `/rooms?${kept}`;
}
