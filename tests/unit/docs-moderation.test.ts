import { describe, expect, it } from "vitest";

import ModerationPage from "@/app/docs/moderation/page";
import { PlanQuestions } from "@/components/screens/PlanQuestions";
import { PERMISSIONS_BY_ROLE } from "@/lib/authz";
import { MAX_QUESTION_ANSWER } from "@/lib/limits";
import { aiSwitchCopy, MODERATION_CHOICES, NAME_MODERATION_REFUSAL, NAME_MODERATION_SANCTION } from "@/lib/moderation-copy";
import { newQuestionsLabel } from "@/lib/question-arrivals";
import { QUESTION_CONTROLS } from "@/lib/question-controls";
import { QUESTION_PIN_LABELS } from "@/lib/question-order";
import { bolded, headings, links, markup, normalise, source, text } from "./support/docs";

/** The guide as sentences: `text` leaves a space where a closing tag met punctuation. */
const sentences = (value: string) => value.replace(/ ([,.:;])/g, "$1");

/* `/docs/moderation`. Its description of the AI is rendered from
 * `moderation-copy.ts`, the module both choosers render, and it must never say
 * the AI judges whether a question is on topic (`AGENTS.md § 2.6`). The
 * moderator's can/cannot lists are held to the real role map. */

const html = markup(ModerationPage);
const guide = text(html);

const HOST_ROOM = source("src/components/screens/HostRoom.tsx");
const ROOM_MODERATION = source("src/components/screens/RoomModeration.tsx");
const MODERATED_QUESTIONS = source("src/components/screens/ModeratedQuestions.tsx");
const QUESTION_ANSWER = source("src/components/screens/QuestionAnswer.tsx");

const QUOTED: ReadonlyArray<readonly [string, string]> = [
  ["Room settings", source("src/lib/room-copy.ts")],
  ["Settings", HOST_ROOM],
  ["Moderation", ROOM_MODERATION],
  ["Questions", HOST_ROOM],
  ["Moderate", source("src/lib/room-copy.ts")],
  ["Audience view", HOST_ROOM],
  ["Answered", HOST_ROOM],
  ["Move to the current session", source("src/components/screens/EarlierQuestions.tsx")],
  ["Edit comment", MODERATED_QUESTIONS],
  ["From the host", QUESTION_ANSWER],
  ["Save comment", QUESTION_ANSWER],
  ["Save and mark answered", QUESTION_ANSWER],
  ["Remove comment", QUESTION_ANSWER],
  ["Open projector", source("src/components/screens/room-actions.ts")],
  ["Off", source("src/lib/room-discussion.ts")],
  ...["Start", "+1 min", "Stop", "Keep going", "Move on"].map(label =>
    [label, source("src/components/screens/QuestionTimer.tsx")] as const),
  ["Undo", source("src/components/screens/PresenterScreen.tsx")],
  ["Rejected by AI", MODERATED_QUESTIONS],
  ["Ban participant", MODERATED_QUESTIONS],
  ["Delete question…", MODERATED_QUESTIONS],
  ["Delete all", MODERATED_QUESTIONS],
  ["Rooms", source("src/components/screens/HostRooms.tsx")],
  ["new questions", source("src/lib/question-arrivals.ts")],
];
/** Clerk renders these, from its CDN, so they are not in this tree to pin
 *  (`AGENTS.md § 1.5`); "Moderator" is also the role's name in the Bar chip. */
const VENDOR = ["Manage", "Members", "Moderator"];
const EMPHASIS = [
  "…", "AI moderation", "To No moderation", "To Human moderation", "To AI moderation",
  ...MODERATION_CHOICES.flatMap(choice => "more" in choice ? [choice.more.title] : []),
];

describe("the Moderation guide says what a ban does to the banned browser", () => {
  it("replaces the room with the paused-participation notice, as the room page does", () => {
    expect(normalise(source("src/components/screens/RoomPage.tsx")))
      .toContain("A moderator paused your participation across this organization's rooms.");
    expect(sentences(guide)).toContain(
      "their phone shows that a moderator paused their participation, in place of the room's questions and surveys.");
  });
});

describe("the Moderation guide quotes controls the product renders", () => {
  it.each(QUOTED)("still renders %j", (quoted, file) => {
    expect(guide).toContain(quoted);
    expect(normalise(file)).toContain(quoted);
  });

  it.each(Object.keys(QUESTION_CONTROLS).filter(control => control !== "ask") as Array<keyof typeof QUESTION_CONTROLS>)("quotes the shared %s control", control => {
    expect(guide).toContain(QUESTION_CONTROLS[control]);
    const render = control === "pin" || control === "unpin"
      ? 'QUESTION_CONTROLS[q.pinned ? "unpin" : "pin"]' : `QUESTION_CONTROLS.${control}`;
    expect(MODERATED_QUESTIONS).toContain(render);
  });

  it("uses the same pin labels as the console and wall", () => {
    expect(source("src/app/docs/moderation/page.tsx")).toContain("QUESTION_PIN_LABELS.top");
    expect(source("src/app/docs/moderation/page.tsx")).toContain("QUESTION_PIN_LABELS.pinned");
    expect(MODERATED_QUESTIONS).toContain("questionPinLabel(q, upNextId, !closed)");
    expect(source("src/components/screens/ProjectorScreen.tsx")).toContain('questionPinLabel(q, upNextId, room.status === "open")');
  });

  it("pins every bold phrase", () => {
    const pinned = new Set([...QUOTED.map(([quoted]) => quoted), ...VENDOR, ...EMPHASIS,
      ...Object.values(QUESTION_CONTROLS), ...Object.values(QUESTION_PIN_LABELS)]);
    expect(bolded(html).filter(phrase => !pinned.has(phrase))).toEqual([]);
  });

  it("quotes the asker's view, the paused note and the arrivals button from their sources", () => {
    expect(guide).toContain('sees "Not accepted in this room." beside it');
    expect(source("src/components/screens/RoomPage.tsx")).toContain("Not accepted in this room.");
    expect(guide).toContain('"AI moderation is paused for today. New questions wait for you."');
    expect(HOST_ROOM).toContain("AI moderation is paused for today. New questions wait for you.");
    expect(newQuestionsLabel(3)).toBe("3 new questions");
    expect(guide).toContain("new questions button");
  });
});

describe("the Moderation guide describes the AI the way the product does", () => {
  it("renders every choice, its sentence and the AI disclosure from moderation-copy", () => {
    expect(headings(html).filter(([level]) => level === 3).slice(0, 3).map(([, title]) => title.replace(/ \(.*\)$/, "")))
      .toEqual(MODERATION_CHOICES.map(choice => choice.title));
    for (const choice of MODERATION_CHOICES) {
      expect(guide).toContain(normalise(choice.hint));
      if ("more" in choice) for (const line of choice.more.body) expect(guide).toContain(normalise(line));
    }
    expect(source("src/app/docs/moderation/page.tsx")).toContain("MODERATION_CHOICES.map(");
  });

  it("says the AI never judges topicality, in the disclosure's own sentence", () => {
    expect(guide).toContain("It never judges whether a question is on topic.");
  });

  it("agrees with the pricing answers on AI availability and fair use", () => {
    for (const copy of [guide, text(markup(PlanQuestions))]) {
      const sentences = copy.split(/(?<=[.!?])\s+/);
      const fairUse = sentences.find(sentence => /AI moderation/i.test(sentence) && /fair use/i.test(sentence));
      expect(fairUse).toMatch(/every plan/i);
      expect(fairUse).toMatch(/includ/i);
      // The daily allowances are never product copy (`AGENTS.md § 2.6`).
      for (const sentence of sentences.filter(line => /allowance|fair use/i.test(line))) {
        expect(sentence).not.toMatch(/\d/);
      }
    }
  });

  it("describes a mode change the way the confirmation does", () => {
    expect(ROOM_MODERATION).toContain("become visible to everyone, including on the projector");
    expect(guide).toContain("every question waiting for review in this session becomes visible to everyone at once, including on the projector");
    expect(ROOM_MODERATION).toContain("aiSwitchCopy(confirmation.aiCount ?? 0)");
    expect(aiSwitchCopy(2)).toContain("review the 2 questions waiting for you, and every new question");
    expect(guide).toContain("reviews new questions and the waiting questions named in the confirmation");
    expect(guide).toContain("Questions sent back by a moderator or already reviewed by AI keep their state");
    expect(ROOM_MODERATION).toContain("keep their current state");
    expect(guide).toContain("keep their state");
  });

  it("quotes the name refusal and the 24-hour sanction from their constants", () => {
    expect(guide).toContain(`"${normalise(NAME_MODERATION_REFUSAL)}"`);
    expect(guide).toContain(`"${normalise(NAME_MODERATION_SANCTION)}"`);
  });

  it("states the comment limit from its constant", () => {
    expect(guide).toContain(`up to ${MAX_QUESTION_ANSWER.toLocaleString("en-US")} characters`);
  });
});

describe("the Moderation guide's role lists match the real roles", () => {
  const section = (from: string, to: string) => guide.slice(guide.indexOf(from), guide.indexOf(to));
  const can = section("What a moderator can do", "What only an administrator can do");
  const cannot = section("What only an administrator can do", "Rooms themselves are in");

  it("gives the moderator exactly what the role map grants", () => {
    const moderator = PERMISSIONS_BY_ROLE.moderator;
    expect(moderator).toEqual(expect.arrayContaining(["room:read", "question:moderate", "participant:ban", "survey:manage"]));
    expect(can).toMatch(/See all of the organization's rooms/); // room:read
    expect(can).toMatch(/Approve, reject, send back, pin and unpin/); // question:moderate
    expect(can).toMatch(/Ban a participant/); // participant:ban
    expect(can).toMatch(/Create, launch and close surveys/); // survey:manage
  });

  it("keeps for administrators what the moderator lacks", () => {
    const adminOnly = PERMISSIONS_BY_ROLE.admin.filter(permission => !PERMISSIONS_BY_ROLE.moderator.includes(permission));
    expect([...adminOnly].sort()).toEqual(["billing:manage", "room:manage", "token:manage"]);
    expect(cannot).toMatch(/Create, open, close, reopen, rename, duplicate or delete rooms/); // room:manage
    expect(cannot).toMatch(/Change a room's moderation setting/); // room:manage
    expect(cannot).toMatch(/Export/); // room:manage
    expect(cannot).toMatch(/billing/); // billing:manage
    expect(cannot).toMatch(/API tokens/); // token:manage
    expect(can).not.toMatch(/export|billing|token|close rooms|moderation setting/i);
  });

  it("links the rooms guide", () => {
    expect(links(html)).toContain("/docs/open-a-room");
  });
});
