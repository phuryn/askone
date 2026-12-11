import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ env: () => ({ APP_URL: "https://askone.test" }) }));
import { NextRequest } from "next/server";
import { GET as zoomInstall } from "@/app/embed/zoom/install/route";
import { GET as keepLink } from "@/app/k/[code]/route";
import { GET as hostLink } from "@/app/h/[code]/route";
import { GET as legacyKeep } from "@/app/keep/receive/route";
import { hashZoomHandoffTicket, hashZoomKeepTicket, mintZoomKeepTicket } from "@/lib/zoom-host-crypto";

/* Links that leave the Zoom panel carry their code in the path, move it into
   a short-lived cookie and redirect to a clean address, without spending it. */
const at = (path: string) => new NextRequest(`https://askone.test${path}`);
const params = (code: string) => ({ params: Promise.resolve({ code }) });

describe("links copied out of Zoom", () => {
  it("redirects a Zoom install to the configured origin through a rewritten host", () => {
    const response = zoomInstall(new NextRequest("http://backend.test/embed/zoom/install?code=example", {
      headers: { host: "backend.test", "x-forwarded-host": "forwarded.example.test" },
    }));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://askone.test/embed/zoom");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.cookies.getAll()).toEqual([]);
  });

  it("uses the external HTTPS origin for keep and host handoffs behind TLS termination", async () => {
    const code = mintZoomKeepTicket();
    const keep = await keepLink(new NextRequest(`http://backend.test/k/${code}`), params(code));
    const host = await hostLink(new NextRequest(`http://backend.test/h/${code}`), params(code));
    expect(keep.headers.get("location")).toBe("https://askone.test/keep");
    expect(host.headers.get("location")).toBe("https://askone.test/h");
    expect(keep.cookies.get("askone_zoom_keep")?.secure).toBe(true);
    expect(host.cookies.get("askone_zoom_handoff")?.secure).toBe(true);
  });
  it("moves a keep code into a /keep cookie and redirects to a clean /keep", async () => {
    const code = mintZoomKeepTicket();
    const response = await keepLink(at(`/k/${code}`), params(code));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://askone.test/keep");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    const cookie = response.cookies.get("askone_zoom_keep");
    expect(cookie).toMatchObject({ value: code, path: "/keep", httpOnly: true, sameSite: "lax", secure: true, maxAge: 3600 });
  });

  it("moves a host-controls code into a /h cookie for ten minutes and redirects to a clean /h", async () => {
    const code = mintZoomKeepTicket();
    const response = await hostLink(at(`/h/${code}`), params(code));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://askone.test/h");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await response.text()).toBe("");
    expect(response.cookies.get("askone_zoom_handoff")).toMatchObject({ value: code, path: "/h", httpOnly: true, maxAge: 600 });
  });

  it("clears the cookie rather than carrying a malformed code", async () => {
    for (const code of ["short", "x".repeat(44), "../keep"]) {
      expect((await keepLink(at(`/k/${encodeURIComponent(code)}`), params(code))).cookies.get("askone_zoom_keep")).toMatchObject({ value: "", maxAge: 0 });
      expect((await hostLink(at(`/h/${encodeURIComponent(code)}`), params(code))).cookies.get("askone_zoom_handoff")).toMatchObject({ value: "", maxAge: 0 });
    }
  });

  it("keeps the L1 query-string keep link working for links issued before L2", () => {
    const code = mintZoomKeepTicket();
    const response = legacyKeep(at(`/keep/receive?t=${code}`));
    expect(response.headers.get("location")).toBe("https://askone.test/keep");
    expect(response.cookies.get("askone_zoom_keep")?.value).toBe(code);
  });

  it("hashes a keep code and a host code differently, so neither can stand in for the other", () => {
    const code = mintZoomKeepTicket();
    expect(hashZoomKeepTicket(code)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashZoomHandoffTicket(code)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashZoomKeepTicket(code)).not.toBe(hashZoomHandoffTicket(code));
  });
});
