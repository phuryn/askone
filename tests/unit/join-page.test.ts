import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import JoinPage, { metadata } from "@/app/join/page";
import sitemap from "@/app/sitemap";
import { SAMPLE_ROOM, sampleJoinUrl } from "@/lib/shot-samples";
import { headings } from "./support/docs";

vi.mock("@/components/screens/PublicLayout", () => ({ PublicLayout: ({ children }: { children: ReactNode }) => children }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error("redirect " + path); } }));

async function render(code?: string, invalid?: string) {
  return renderToStaticMarkup(await JoinPage({ searchParams: Promise.resolve({ code, invalid }) }));
}

describe("the public code entry page", () => {
  it("lists only the canonical page and gives it one heading and concise metadata", async () => {
    expect(metadata.alternates?.canonical).toBe("/join");
    expect(metadata.title).toBe("Join a session");
    expect(metadata.description).toBeTruthy();
    expect(metadata.description!.length).toBeLessThanOrEqual(155);
    expect(metadata.openGraph).toBeUndefined();
    expect(metadata.twitter).toBeUndefined();
    expect(headings(await render())).toEqual([[1, "Join a session"]]);
    expect(sitemap().filter(entry => new URL(entry.url).pathname === "/join")).toHaveLength(1);
  });

  it("starts with a labelled native form and an inert example on this site's host", async () => {
    const html = await render();
    expect(html).toMatch(/<form\b(?=[^>]*method="get")(?=[^>]*action="\/join")/);
    expect(html).toMatch(/<label [^>]*for="room-code">Room code<\/label>/);
    expect(html).toMatch(/<input\b(?=[^>]*id="room-code")(?=[^>]*name="code")/);
    expect(html).not.toContain("aria-invalid");
    expect(html).toContain("Six letters and numbers. Lower case and spaces are fine.");
    expect(html).toContain(sampleJoinUrl(SAMPLE_ROOM.code).replace("https://", ""));
    expect(html).toContain('data-theme="dark"');
  });

  /* Round 81 #2: what the person typed never stays in a page address, because Clarity
     receives addresses and the privacy policy says it masks the text you enter. */
  it.each(["", " ab ", "<script>", "Coaching with Maya Chen: every Tuesday at 18:00"])(
    "sends invalid input %j to a clean address that carries none of it", async input => {
      await expect(render(input)).rejects.toThrow(/^redirect \/join\?invalid=1$/);
    });

  /* Round 82 #1: Netlify completes a bare redirect target with the incoming query, so a
     successful redirect carries a fixed query of its own and never the pasted text. */
  it("sends a whole pasted invite to the room with a fixed query, never the pasted text", async () => {
    const invite = "Coaching with Maya Chen: every Tuesday at 18:00. Ask and vote from your phone at askone.org/r/ABC234, or go to askone.org/join and enter ABC234. No account needed.";
    await expect(render(invite)).rejects.toThrow(/^redirect \/r\/ABC234\?joined=1$/);
  });

  it("describes the error on the clean address with an empty field", async () => {
    const html = await render(undefined, "1");
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="room-code-note"');
    expect(html).toMatch(/id="room-code-note"><span class="field__error">A code has six characters/);
    expect(html).not.toMatch(/<input\b[^>]*\bvalue="[^"]+"/);
  });

  it("redirects even a fictional code to the local room route without resolving it", async () => {
    await expect(render("https://other.example/r/tea-m45?x=1")).rejects.toThrow(/^redirect \/r\/TEAM45\?joined=1$/);
  });
});
