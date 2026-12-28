import { describe, expect, it, vi } from "vitest";
import { leanCoffeeReturn } from "@/lib/embed-policy";
import { hasSignupSource, readLandingSource, readSignupSource, signupHref, signupSourceQuery, withoutSignupSource } from "@/lib/signup-source";

const landing = (search = "", referrer = "", path = "/pricing") =>
  readLandingSource(search, referrer, path, "app.example.test");

describe("first sign-up source", () => {
  it("normalizes the three campaign labels, hostname and known landing path", () => {
    const source = landing("?utm_source=%20NewsLetter%20&utm_medium=E-Mail&utm_campaign=Winter.2026_1",
      "https://WWW.Example.COM:8443/private/path?token=hidden#hash", "/pricing");
    expect(source).toEqual({
      utm_source: "newsletter", utm_medium: "e-mail", utm_campaign: "winter.2026_1",
      referrer_domain: "example.com", landing_path: "/pricing",
    });
    expect(readSignupSource(new URLSearchParams(signupSourceQuery(source!)))).toEqual(source);
  });

  it.each(["utm_source", "utm_medium", "utm_campaign"] as const)("bounds %s before it reaches any return URL", field => {
    const atLimit = "a".repeat(64);
    expect(landing(`?${field}=${atLimit}`)?.[field]).toBe(atLimit);
    for (const raw of ["a".repeat(65), "<script>", "a/b", "a@b", "two words", "a+z", "é", "a\nb", "%20", "_abc"]) {
      expect(landing(`?${field}=${encodeURIComponent(raw)}`)?.[field], raw).toBe("other");
    }
    expect(landing(`?${field}=%20%20`)).toBeNull();
    expect(landing(`?${field}=FIRST&${field}=second`)?.[field]).toBe("first");
    expect(landing(`?${field}=%E0%A4%A`)?.[field]).toBe("other");
    expect(readSignupSource(new URLSearchParams({ [`signup_${field}`]: atLimit + "z" }))?.[field]).toBe("other");
  });

  it("counts a per-recipient token as other, and keeps campaign names", () => {
    for (const token of ["subscriber-123456", "20261224", "3f2a9c1e-5b7d-4c11-9a2e-0d6f8b1c2e3a",
      "test-3f2a9c1e5b7d4c11", "u.deadbeefcafe1"]) {
      expect(landing(`?utm_campaign=${token}`)?.utm_campaign, token).toBe("other");
      expect(readSignupSource(new URLSearchParams({ signup_utm_source: token }))?.utm_source, token).toBe("other");
    }
    for (const name of ["winter.2026_1", "q4-launch", "spring-2026-12", "newsletter", "test-ghijklmnopqrstuv", "decade", "facadebeadedcafe"]) {
      expect(landing(`?utm_campaign=${name}`)?.utm_campaign, name).toBe(name);
    }
  });

  it("drops only the signup fields from the dashboard address", () => {
    expect(hasSignupSource({ signup_utm_source: "news" })).toBe(true);
    expect(hasSignupSource({ after: "abc", new: "1" })).toBe(false);
    // Never bare: Netlify would reattach the incoming query and loop (K9).
    expect(withoutSignupSource({ signup_utm_source: "news", signup_landing_path: "/" })).toBe("/rooms?welcome=1");
    expect(withoutSignupSource({ signup_utm_source: "news", new: "1", after: "c 1" })).toBe("/rooms?after=c+1&new=1");
    expect(withoutSignupSource({ signup_utm_source: "news", new: ["1", "2"] })).toBe("/rooms?welcome=1");
    expect(hasSignupSource({ welcome: "1" })).toBe(false);
  });

  it.each([
    // AskOne's own deployment hosts are in signup-source-hosts.test.ts,
    // which the public export leaves out (excludedUnit): it refuses their names.
    "", "https://askone.org/", "https://www.askone.org/", "https://A.Events.AskOne.org/",
    "https://events.askone.org./", "https://app.example.test/", "https://APP.example.test./",
    "http://localhost:3000/", "http://127.0.0.1:3101/",
    "http://[::1]:3101/",
  ])("has no referring source for %s", referrer => {
    expect(landing("", referrer)).toBeNull();
    expect(landing("?utm_source=share", referrer)?.referrer_domain).toBe("");
  });

  it("keeps a genuine external hostname, never its credentials, port, path or query", () => {
    expect(landing("", "https://user:pass@www.www.askone.org.example.com:81/private?email=x")?.referrer_domain)
      .toBe("askone.org.example.com");
    expect(landing("", "https://www.Example.COM./")?.referrer_domain).toBe("example.com");
    expect(landing("", "https://xn--bcher-kva.example/")?.referrer_domain).toBe("xn--bcher-kva.example");
    expect(readLandingSource("", "https://my-test.example/", "/", "my-test.example")).toBeNull();
  });

  it("bounds malformed and oversized domains and never accepts a path in a returned hostname", () => {
    const maximum = ["a".repeat(63), "b".repeat(63), "c".repeat(63), "d".repeat(61)].join(".");
    expect(maximum).toHaveLength(253);
    expect(landing("", `https://${maximum}/`)?.referrer_domain).toBe(maximum);
    for (const referrer of ["not a url", "file:///private", "https://bad-.example/", "https://a_b.example/",
      "https://192.0.2.1/", `https://${maximum}d/`, `https://${"a".repeat(64)}.example/`]) {
      expect(landing("", referrer)?.referrer_domain, referrer).toBe("other");
    }
    const returned = (domain: string) => readSignupSource(new URLSearchParams({
      signup_utm_source: "news", signup_referrer_domain: domain, signup_landing_path: "/",
    }))?.referrer_domain;
    expect(returned("example.com/private?email=x")).toBe("other");
    expect(returned("www.EVENTS.askone.org")).toBe("");
    expect(returned("www.EXAMPLE.COM")).toBe("example.com");
  });

  it("uses only known public paths and ignores a landing path on its own", () => {
    expect(landing("?utm_medium=share", "", "/docs/meet")?.landing_path).toBe("/docs/meet");
    for (const path of ["/r/SECRET", "/rooms/private", "/unknown", "/%70ricing", "/pricing?x=1", "/".repeat(300)]) {
      expect(landing("?utm_medium=share", "", path)?.landing_path).toBe("other");
    }
    expect(landing("", "", "/")).toBeNull();
    expect(readSignupSource(new URLSearchParams({ signup_landing_path: "/pricing" }))).toBeNull();
    expect(readSignupSource(new URLSearchParams({ signup_utm_source: "news", signup_landing_path: "/r/SECRET" }))?.landing_path).toBe("other");
  });

  it("produces only bounded ASCII campaign labels for arbitrary byte values and round-trips them", () => {
    for (let code = 0; code <= 255; code++) {
      const raw = `a${String.fromCharCode(code)}z`;
      const source = landing(new URLSearchParams({
        utm_source: raw, utm_medium: raw, utm_campaign: raw,
      }).toString());
      expect(source).not.toBeNull();
      for (const field of ["utm_source", "utm_medium", "utm_campaign"] as const) {
        expect(source![field]).toMatch(/^[a-z0-9][a-z0-9._-]{0,63}$/);
      }
      expect(readSignupSource(new URLSearchParams(signupSourceQuery(source!)))).toEqual(source);
    }
  });

  it("keeps the Lean Coffee preset and carries the same source as Start free", () => {
    const preset = "/rooms?new=1&preset=lean-coffee";
    const source = landing("?utm_source=news", "https://ref.example/", "/lean-coffee");
    const href = signupHref(preset, source);
    expect(href).toBe(preset + "&signup_utm_source=news&signup_referrer_domain=ref.example&signup_landing_path=%2Flean-coffee");
    const query = new URL(href, "https://askone.org").searchParams;
    expect(readSignupSource(query)).toEqual(source);
    expect(withoutSignupSource(Object.fromEntries(query))).toBe(preset);
    expect(signupHref(preset, landing("", "", "/lean-coffee"))).toBe(preset);
    expect(signupHref(preset + "&extra=1", source)).toBe(preset + "&extra=1");
  });

  it("accepts only the exact preset return with optional canonical source fields on our origin", () => {
    vi.stubEnv("APP_URL", "https://app.example.test");
    vi.stubEnv("DEPLOY_PRIME_URL", "");
    try {
      const preset = "/rooms?new=1&preset=lean-coffee";
      const tagged = preset + "&signup_utm_source=news&signup_landing_path=%2Flean-coffee";
      for (const path of [preset, tagged]) {
        expect(leanCoffeeReturn(path)).toBe(path);
        expect(leanCoffeeReturn("https://app.example.test" + path)).toBe(path);
      }
      for (const path of ["https://elsewhere.test" + tagged, "//elsewhere.test" + tagged,
        tagged + "#extra", tagged + "&new=1", tagged + "&signup_unknown=x", tagged + "&redirect_url=/",
        tagged.replace("news", "u123456"), tagged.replace("lean-coffee", "other"), "/rooms?new=1"]) {
        expect(leanCoffeeReturn(path), path).toBeNull();
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("round-trips the return address for a bare sign-up link and leaves other auth flows alone", () => {
    const source = landing("?utm_source=news", "https://ref.example/", "/");
    const rewritten = new URL(signupHref("/sign-up", source), "https://askone.org");
    expect(rewritten.pathname).toBe("/sign-up");
    const target = new URL(rewritten.searchParams.get("redirect_url")!, rewritten.origin);
    expect(target.pathname).toBe("/rooms");
    expect(target.origin).toBe(rewritten.origin);
    expect(readSignupSource(target.searchParams)).toEqual(source);
    for (const href of ["/sign-up?redirect_url=%2Fkeep", "/sign-up?redirect_url=%2Ffollow",
      "/sign-up?redirect_url=%2Frooms%2FABC123", "/sign-in", "/rooms", "https://elsewhere.example/sign-up"]) {
      expect(signupHref(href, source)).toBe(href);
    }
    expect(signupHref("/sign-up", null)).toBe("/sign-up");
  });
});
