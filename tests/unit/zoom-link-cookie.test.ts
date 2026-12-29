import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const handoff = vi.hoisted(() => ({ headers: vi.fn(), cookies: vi.fn(), redeem: vi.fn() }));
vi.mock("next/headers", () => ({ headers: handoff.headers, cookies: handoff.cookies }));
vi.mock("@/lib/zoom-host", () => ({ redeemZoomHostHandoff: handoff.redeem }));
vi.mock("@/lib/env", () => ({ env: () => ({ APP_URL: "https://askone.test" }) }));
import { NextRequest } from "next/server";
import { GET as zoomInstall } from "@/app/embed/zoom/install/route";
import { GET as keepLink } from "@/app/k/[code]/route";
import { GET as hostLink } from "@/app/h/[code]/route";
import { POST as openHost } from "@/app/h/open/route";
import { hashZoomHandoffTicket, hashZoomKeepTicket, mintZoomKeepTicket } from "@/lib/zoom-host-crypto";

/* Links that leave the Zoom panel carry their code in the path, move it into
   a short-lived cookie and redirect to a clean address, without spending it. */
const at = (path: string) => new NextRequest(`https://askone.test${path}`);
const params = (code: string) => ({ params: Promise.resolve({ code }) });

describe("links copied out of Zoom", () => {
  it("checks the origin before touching a pending handoff even when the browser sends no cookie", async () => {
    handoff.headers.mockResolvedValue(new Headers({ host: "askone.test", origin: "https://other.test" }));
    handoff.cookies.mockResolvedValue({ get: () => undefined });
    const response = await openHost(new Request("https://askone.test/h/open", { method: "POST" }));
    expect(response.status).toBe(403);
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(handoff.cookies).not.toHaveBeenCalled();
    expect(handoff.redeem).not.toHaveBeenCalled();
  });

  it("expires a submitted handoff with the original cookie attributes behind TLS termination", async () => {
    handoff.headers.mockResolvedValue(new Headers({ host: "askone.test", origin: "https://askone.test" }));
    handoff.cookies.mockResolvedValue({ get: () => ({ value: mintZoomKeepTicket() }) });
    handoff.redeem.mockResolvedValue({ openRoomCode: "ABC234" });
    const response = await openHost(new Request("http://backend.test/h/open", { method: "POST" }));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://askone.test/embed/zoom?code=ABC234");
    const cookie = response.headers.get("set-cookie");
    for (const flag of ["askone_zoom_handoff=", "Path=/h", "HttpOnly", "SameSite=lax", "Secure", "Max-Age=0",
      "Expires=Thu, 01 Jan 1970 00:00:00 GMT"]) {
      expect(cookie).toContain(flag);
    }
  });

  it("redirects a Zoom install to the configured origin through a rewritten host", () => {
    const response = zoomInstall(new NextRequest("http://backend.test/embed/zoom/install?code=example", {
      headers: { host: "backend.test", "x-forwarded-host": "forwarded.example.test" },
    }));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://askone.test/embed/zoom?installed=1");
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

  it("hashes a keep code and a host code differently, so neither can stand in for the other", () => {
    const code = mintZoomKeepTicket();
    expect(hashZoomKeepTicket(code)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashZoomHandoffTicket(code)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashZoomKeepTicket(code)).not.toBe(hashZoomHandoffTicket(code));
  });
});
