import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NotFoundView } from "@/app/not-found";

/* For a room link the 404 means a mistyped code or a deleted room: public room
   resolution opens a closed room and says so (`005`). Until L63 the page told the
   visitor a code stops working when the host closes the room. */
describe("the room not-found page", () => {
  const html = renderToStaticMarkup(createElement(NotFoundView, { retry: true }));
  const text = html.replace(/<[^>]+>/g, "").replace(/&rsquo;/g, "’");

  it("offers a same-tab retry and keeps the footer links in new tabs", () => {
    const [body, footer] = html.split("<footer");
    const retry = body.match(/<a\b[^>]*>Enter another code<\/a>/)?.[0];
    expect(retry).toContain('href="/join"');
    expect(retry).toContain("btn--ghost");
    expect(retry).not.toContain("target=");
    const links = footer.match(/<a\b[^>]*>/g)!;
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link).toContain('target="_blank"');
  });

  /* Round 81 #3: inside a Meet or Zoom panel `/join` cannot load (it refuses framing),
     so the embed surface keeps the page without the retry. */
  it("offers no retry inside a meeting panel", () => {
    const embed = renderToStaticMarkup(createElement(NotFoundView, { retry: false }));
    expect(embed).not.toContain("Enter another code");
    expect(embed).not.toContain('href="/join"');
    expect(embed).toContain("This room isn");
  });

  it("sends the visitor back to the code and never blames closing", () => {
    expect(text).toContain("This room isn’t open.");
    expect(text).toContain("Check the code on the screen at the front of the room");
    expect(text).toContain("A closed room’s link keeps working until the room is deleted.");
    expect(text).not.toMatch(/stops working when the host closes/);
  });

  /* Round 53: deletion deadlines differ by room kind and close date, and a demo room
     recorded in `demo_room_resets` is never deleted, so this page promises no number of days. */
  it("names no retention period", () => {
    expect(text).not.toMatch(/\d+\s*(day|hour)/i);
  });
});
