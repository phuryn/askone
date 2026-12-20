import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import NotFound from "@/app/not-found";

/* For a room link the 404 means a mistyped code or a deleted room: public room
   resolution opens a closed room and says so (`005`). Until L63 the page told the
   visitor a code stops working when the host closes the room. */
describe("the room not-found page", () => {
  const text = renderToStaticMarkup(createElement(NotFound)).replace(/<[^>]+>/g, "").replace(/&rsquo;/g, "’");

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
