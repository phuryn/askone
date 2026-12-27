import { DEMO_FILM, filmDuration } from "@/lib/demo-film";
import { COMPANY } from "@/lib/legal";
import { PITCH, SITE_NAME } from "@/lib/metadata";
import { FREE } from "@/lib/plan";

/* The homepage's JSON-LD: who makes AskOne and what it is, for search engines
 * and AI answers that read the served HTML and run no script. Every field is
 * something a visitor can see on the site: the name, the pitch, the company in
 * the footer, the free plan on /pricing, the public repository linked from
 * /docs/mcp. A field the site does not show is a claim nobody reviews, so add
 * one here only with the page that shows it. */

export const PUBLIC_REPOSITORY = "https://github.com/phuryn/askone";

/* AskOne's public review profiles, linked from /about's How to reach us: G2
 * (approved 14 December 2026), Toolradar (listed the same day) and Capterra
 * (live 24 December 2026). */
export const REVIEW_PROFILES = [
  { name: "G2", href: "https://www.g2.com/products/askone/reviews" },
  { name: "Capterra", href: "https://www.capterra.com/p/10314212/AskOne/" },
  { name: "Toolradar", href: "https://toolradar.com/tools/askone" },
] as const;

/* Capterra's sister directories, live 24 December 2026. They show Capterra's
 * reviews rather than take their own, so /about names them as listings, not
 * as places to write a review. */
export const LISTING_PROFILES = [
  { name: "GetApp", href: "https://www.getapp.com/all-software/a/askone/" },
  { name: "Software Advice", href: "https://www.softwareadvice.com/product/821748-AskOne/" },
] as const;

/* The `askone-mcp` release that carries the Claude Desktop bundle. App releases
 * (`l53-…`) are GitHub's Latest and carry no bundle, so nothing links
 * `releases/latest` for it (round 15, 2026-12-13: the guide's link opened L52).
 * Bumped with the package (`open-source/mcp-release.md`, step 1);
 * `tests/unit/docs-mcp.test.ts` holds it to `packages/askone-mcp/package.json`. */
export const MCP_PACKAGE_VERSION = "1.2.3";
export const MCP_BUNDLE_RELEASE = `${PUBLIC_REPOSITORY}/releases/tag/v${MCP_PACKAGE_VERSION}`;

export const ABOUT_DESCRIPTION =
  `AskOne is a live Q&A and polling tool with free AI moderation, made by ${COMPANY.name} in Warsaw, ` +
  "the company behind The Product Compass newsletter.";

function organizationNode(site: URL) {
  const home = new URL("/", site).href;
  return {
    "@type": "Organization" as const,
    "@id": `${home}#organization`,
    name: SITE_NAME,
    url: home,
    logo: { "@type": "ImageObject" as const, url: new URL("/apple-icon", site).href, width: 180, height: 180 },
    parentOrganization: { "@type": "Organization" as const, name: COMPANY.name },
    sameAs: [PUBLIC_REPOSITORY, ...[...REVIEW_PROFILES, ...LISTING_PROFILES].map(profile => profile.href)],
  };
}

export function homeStructuredData(site: URL) {
  const home = new URL("/", site).href;
  const org = organizationNode(site);
  const organization = org["@id"];
  return {
    "@context": "https://schema.org",
    "@graph": [
      org,
      {
        "@type": "WebSite" as const,
        "@id": `${home}#website`,
        name: SITE_NAME,
        url: home,
        description: PITCH,
        publisher: { "@id": organization },
      },
      {
        "@type": "WebApplication" as const,
        "@id": `${home}#app`,
        name: SITE_NAME,
        url: home,
        description: PITCH,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Any",
        offers: { "@type": "Offer", name: FREE.planName, price: "0", priceCurrency: "USD", url: new URL("/pricing", site).href },
        publisher: { "@id": organization },
      },
      demoFilmStructuredData(site, "/"),
    ],
  };
}

/** `/about`'s JSON-LD: an `AboutPage` whose subject is the same `Organization`
 *  declared by `homeStructuredData` (same `@id`), carrying only fields the
 *  `/about` page itself shows (postal address, configured email when present,
 *  and public repository). No `FAQPage` markup. */
export function aboutStructuredData(site: URL, contactEmail = "") {
  const home = new URL("/", site).href;
  const about = new URL("/about", site).href;
  const org = organizationNode(site);
  const organization = org["@id"];
  const website = `${home}#website`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "AboutPage",
        "@id": `${about}#webpage`,
        url: about,
        name: `About ${SITE_NAME}`,
        description: ABOUT_DESCRIPTION,
        mainEntity: { "@id": organization },
        about: { "@id": organization },
        isPartOf: { "@id": website },
      },
      {
        ...org,
        ...(contactEmail ? { email: contactEmail } : {}),
        parentOrganization: {
          "@type": "Organization",
          name: COMPANY.name,
          address: {
            "@type": "PostalAddress",
            streetAddress: COMPANY.street,
            postalCode: COMPANY.postcode,
            addressLocality: COMPANY.city,
            addressCountry: COMPANY.country,
          },
        },
      },
      {
        "@type": "WebSite",
        "@id": website,
        name: SITE_NAME,
        url: home,
        publisher: { "@id": organization },
      },
    ],
  };
}

/** Both players serve the same file. The landing uses its shorter title. */
export function demoFilmStructuredData(site: URL, path: "/" | "/slido-alternative") {
  const home = new URL("/", site).href;
  return {
    "@context": "https://schema.org",
    "@type": "VideoObject" as const,
    "@id": `${new URL(path, site).href}#demo-film`,
    name: path === "/" ? DEMO_FILM.shortTitle : DEMO_FILM.title,
    sameAs: DEMO_FILM.youtube,
    description: DEMO_FILM.description,
    thumbnailUrl: [new URL(DEMO_FILM.poster, site).href],
    uploadDate: DEMO_FILM.uploadDate,
    duration: filmDuration(DEMO_FILM.seconds),
    contentUrl: new URL(DEMO_FILM.video, site).href,
    inLanguage: "en",
    publisher: { "@type": "Organization", "@id": `${home}#organization`, name: SITE_NAME, url: home },
  };
}

/** For a `<script type="application/ld+json">`: `<` is escaped, so no value
 *  can close the element it sits in. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
