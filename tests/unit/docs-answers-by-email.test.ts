import { describe, expect, it, vi } from "vitest";
import AnswersByEmailPage from "@/app/docs/answers-by-email/page";
import { nextDocsEntry } from "@/lib/docs";
import { ORGANIZATION_CLOSED_RETENTION_DAYS } from "@/lib/organization-retention";
import { QUESTION_CONTROLS } from "@/lib/question-controls";
import { ANSWER_EMAIL, FOLLOW_BATCH, FOLLOW_DELIVERY, FOLLOW_PRIVACY, HOST_INSTRUCTIONS, ROOM_LABELS } from "@/lib/room-copy";
import { bolded, headings, links, markup, normalise, text } from "./support/docs";

// A caption or a control in an inert example must never satisfy a prose check.
const html = markup(AnswersByEmailPage);
const prose = (page: string) => page.replace(/<figure\b[\s\S]*?<\/figure>/g, "");
const body = prose(html);
const guide = text(body);

describe("Answers by email", () => {
  it("sits between Moderation and results and links to Live Q&A, Support and privacy", () => {
    const href = "/docs/answers-by-email";
    expect(nextDocsEntry("/docs/moderation").href).toBe(href);
    expect(nextDocsEntry(href).href).toBe("/docs/survey-results");
    expect(links(body)).toEqual(expect.arrayContaining(["/live-qa", "/support", "/privacy"]));
    expect(headings(body).at(-1)).toEqual([2, "Support"]);
  });

  it("quotes the controls for both roles, including the two different Stops", () => {
    expect(new Set(bolded(body))).toEqual(new Set([
      ...Object.values(ROOM_LABELS), ...Object.values(ANSWER_EMAIL),
      QUESTION_CONTROLS.approve, QUESTION_CONTROLS.comment, QUESTION_CONTROLS.markAnswered,
    ]));
    for (const promise of [FOLLOW_PRIVACY, FOLLOW_DELIVERY, FOLLOW_BATCH, HOST_INSTRUCTIONS]) {
      expect(guide).toContain(normalise(promise));
    }
    expect(guide).toContain(`${ORGANIZATION_CLOSED_RETENTION_DAYS} days`);
    expect(guide).toContain("Following is private. The host, moderators and the organization never see your email or your account.");
    expect(guide).toContain("A display name you type still appears beside your question.");
    expect(guide).toContain("One email can hold several answers.");
    expect(guide).not.toMatch(/\b(anonymous(?:ly)?|participant|receipt|token|Resend|only once|exactly once)\b/i);
  });

  it("distinguishes written answers from a room status for hosts and askers", () => {
    expect(guide).toContain("Check how many answers are ready and how many people they're for.");
    expect(guide).toContain("Review each question and its written answer before you confirm.");
    expect(guide).toContain("Only written answers are emailed.");
    expect(guide).toContain("Mark answered only changes what the room shows.");
    expect(guide).toContain("If the host answers aloud");
    expect(guide).toContain(", Answered and Earlier");
    expect(guide).toContain("without publishing it");
    // Pawel, 2026-12-18: "Press send when the answers are final. It will send all unsent answers."
    expect(guide).toContain("when your answers are final. It sends every written answer that hasn't been emailed yet.");
    expect(guide).toContain("An answer that was emailed is not sent again, even if you edit it.");
    expect(guide).not.toMatch(/no written answer was added|comment or choose Mark answered/i);
    expect(FOLLOW_DELIVERY).toContain("written answers");
  });

  it("follows a change in the shared copy even if the old words remain in pictures", async () => {
    vi.resetModules();
    vi.doMock("@/lib/room-copy", () => ({
      ROOM_LABELS,
      ANSWER_EMAIL: Object.fromEntries(Object.keys(ANSWER_EMAIL).map(key => [key, `control-${key}`])),
      FOLLOW_PRIVACY: "asker-privacy", FOLLOW_DELIVERY: "asker-delivery", HOST_INSTRUCTIONS: "host-privacy",
      FOLLOW_BATCH: "asker-batch",
    }));
    try {
      const page = await import("@/app/docs/answers-by-email/page");
      const changed = prose(markup(page.default));
      for (const key of Object.keys(ANSWER_EMAIL)) expect(bolded(changed)).toContain(`control-${key}`);
      for (const line of ["asker-privacy", "asker-delivery", "asker-batch", "host-privacy"]) expect(text(changed)).toContain(line);
    } finally {
      vi.doUnmock("@/lib/room-copy");
      vi.resetModules();
    }
  });

  it("shows a checked switch, a waiting group and the phone offer without live destinations", () => {
    const pictures = [...html.matchAll(/<figure\b[\s\S]*?<\/figure>/g)].map(match => match[0]);
    expect(pictures).toHaveLength(3);
    expect(pictures[0]).toMatch(/<input [^>]*role="switch"[^>]*checked=""/);
    expect(text(pictures[0])).toContain(normalise(HOST_INSTRUCTIONS));
    expect(pictures[1]).toContain('class="qgroup"');
    expect(text(pictures[1])).toContain(ANSWER_EMAIL.waiting);
    expect(text(pictures[1])).toContain("The mark disappears when you save a public comment.");
    expect(pictures[2]).toContain("shot--phone");
    for (const label of [ANSWER_EMAIL.follow, FOLLOW_PRIVACY, FOLLOW_DELIVERY]) {
      expect(text(pictures[2])).toContain(normalise(label));
    }
    expect(pictures.flatMap(links)).toEqual([]);
  });
});
