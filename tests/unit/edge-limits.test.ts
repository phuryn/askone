import { describe, expect, it } from "vitest";
import { config as audience, AUDIENCE_POSTS_PER_MINUTE } from "../../netlify/edge-functions/audience-post-limit";
import { config as host, HOST_POSTS_PER_MINUTE } from "../../netlify/edge-functions/host-post-limit";

/* The two flood limits at Netlify's edge (`prompts/008`). Nothing local can
   run them, so this pins the declarations: a number that drifts, or a rule that
   quietly starts counting GETs, should fail somewhere the repository can see —
   the same reason `plan.test.ts` pins the feature slugs. */
describe("edge flood limits", () => {
  it("both rules match POST and nothing else", () => {
    expect(host.method).toEqual(["POST"]);
    expect(audience.method).toEqual(["POST"]);
  });

  it("the host rule covers everything except the public room, the embeds, following and the API", () => {
    expect(host.path).toBe("/*");
    expect(host.excludedPath).toEqual(["/r/*", "/embed/*", "/follow/*", "/api/*"]);
  });

  it("the audience rule sits on the public room, the embeds and both follow confirmation and email Stop", () => {
    expect(audience.path).toEqual(["/r/*", "/embed/*", "/follow/*", "/api/answer-stop/*"]);
    expect(audience.excludedPath).toBeUndefined();
  });

  it("60 a minute for a host, 3,000 for a hall, per IP, over sixty seconds", () => {
    expect(HOST_POSTS_PER_MINUTE).toBe(60);
    expect(AUDIENCE_POSTS_PER_MINUTE).toBe(3000);
    expect(host.rateLimit?.windowLimit).toBe(60);
    expect(audience.rateLimit?.windowLimit).toBe(3000);
    for (const rule of [host, audience]) {
      expect(rule.rateLimit?.windowSize).toBe(60);
      expect(rule.rateLimit?.aggregateBy).toContain("ip");
      expect(rule.onError).toBe("bypass");
    }
  });
});
