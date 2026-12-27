import { describe, expect, it } from "vitest";

import { aboutStructuredData, homeStructuredData, jsonLd } from "@/lib/structured-data";

/* The homepage's and `/about`'s JSON-LD (`src/lib/structured-data.ts`). What
 * they say against the served pages is checked in e2e; this holds their shape. */

describe("the homepage's structured data", () => {
  const data = homeStructuredData(new URL("https://askone.test"));
  const graph = data["@graph"];

  it("is absolute on the site's own host", () => {
    expect(graph.map(node => node["@id"])).toEqual(
      ["organization", "website", "app", "demo-film"].map(id => `https://askone.test/#${id}`),
    );
    expect(graph.map(node => node["@type"])).toEqual(["Organization", "WebSite", "WebApplication", "VideoObject"]);
  });

  it("points every reference at a node it carries", () => {
    const ids = new Set(graph.map(node => node["@id"]));
    const references = JSON.stringify(data).match(/\{"@id":"[^"]+"\}/g) ?? [];
    expect(references.length).toBeGreaterThan(0);
    for (const reference of references) expect(ids.has(JSON.parse(reference)["@id"])).toBe(true);
  });

  it("cannot close the script element it is served in", () => {
    expect(jsonLd({ name: "</script><script>alert(1)</script>" })).not.toContain("<");
    expect(JSON.parse(jsonLd({ name: "</script>" })).name).toBe("</script>");
  });
});

describe("/about's structured data", () => {
  const home = homeStructuredData(new URL("https://askone.test"));
  const homeOrg = home["@graph"].find(node => node["@type"] === "Organization")!;

  it("declares an AboutPage whose subject is the homepage's Organization and emits no FAQPage", () => {
    const data = aboutStructuredData(new URL("https://askone.test"), "help@example.test");
    const graph = data["@graph"];
    expect(graph.map(node => node["@type"])).toEqual(["AboutPage", "Organization", "WebSite"]);
    const aboutPage = graph[0] as { "@id": string; mainEntity: { "@id": string }; about: { "@id": string } };
    const org = graph[1] as { "@id": string; email?: string };
    expect(aboutPage["@id"]).toBe("https://askone.test/about#webpage");
    expect(org["@id"]).toBe(homeOrg["@id"]);
    expect(aboutPage.mainEntity).toEqual({ "@id": homeOrg["@id"] });
    expect(aboutPage.about).toEqual({ "@id": homeOrg["@id"] });
    expect(org.email).toBe("help@example.test");

    const ids = new Set(graph.map(node => node["@id"]));
    const references = JSON.stringify(data).match(/\{"@id":"[^"]+"\}/g) ?? [];
    expect(references.length).toBeGreaterThan(0);
    for (const reference of references) expect(ids.has(JSON.parse(reference)["@id"])).toBe(true);
  });

  it("omits email when no contact mailbox is configured", () => {
    const data = aboutStructuredData(new URL("https://askone.test"));
    const org = data["@graph"].find(node => node["@type"] === "Organization") as { email?: string };
    expect(org.email).toBeUndefined();
  });
});
