import type { MetadataRoute } from "next";
import { DOCS_SITEMAP_PATHS } from "@/lib/docs";
import { INTEGRATION_LINKS } from "@/lib/integration-pages";
import { siteUrl } from "@/lib/site-url";

/** Every public page that carries its own canonical: product pages, the
 *  Works with pages, all documentation including the integration setup
 *  guides, the code entry page, support and the legal pages. Room addresses are unlisted. */
export default function sitemap(): MetadataRoute.Sitemap {
  const site = siteUrl();
  const updated = new Date();

  return [
    { url: new URL("/", site).toString(), lastModified: updated, priority: 1 },
    { url: new URL("/pricing", site).toString(), lastModified: updated, priority: 0.8 },
    ...["/live-qa", "/lean-coffee", "/polls", "/ai-moderation", "/custom-branding", "/slido-alternative", "/mentimeter-alternative"].map(path =>
      ({ url: new URL(path, site).toString(), lastModified: updated, priority: 0.8 }),
    ),
    { url: new URL("/join", site).toString(), lastModified: updated, priority: 0.5 },
    { url: new URL("/about", site).toString(), lastModified: updated, priority: 0.5 },
    { url: new URL("/brand", site).toString(), lastModified: updated, priority: 0.5 },
    ...INTEGRATION_LINKS.map(({ href }) => ({ url: new URL(href, site).toString(), lastModified: updated, priority: 0.5 })),
    ...DOCS_SITEMAP_PATHS.map(path => ({ url: new URL(path, site).toString(), lastModified: updated, priority: 0.5 })),
    { url: new URL("/support", site).toString(), lastModified: updated, priority: 0.5 },
    { url: new URL("/terms", site).toString(), lastModified: updated, priority: 0.3 },
    { url: new URL("/privacy", site).toString(), lastModified: updated, priority: 0.3 },
  ];
}
