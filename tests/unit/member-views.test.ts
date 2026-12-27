import { readFileSync } from "node:fs";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parse, type Declaration, type Rule } from "postcss";
import { describe, expect, it, vi } from "vitest";

// Real console/dashboard, question rows, navigation and kit markup. Clerk,
// actions and router are inert; no database or browser/layout is exercised.
vi.mock("@clerk/nextjs", () => ({ OrganizationSwitcher: () => createElement("button", null, "Workshop team"), UserButton: () => null,
  useClerk: () => ({ openOrganizationProfile: () => {} }), useOrganization: () => ({ organization: null }) }));
vi.mock("@/components/screens/WorkspaceOrganizationSwitcher", () => ({
  WorkspaceOrganizationSwitcher: ({ canManage, canTokens }: { canManage: boolean; canTokens: boolean }) =>
    createElement("button", { "data-can-manage": canManage, "data-can-tokens": canTokens }, "Workshop team"),
}));
vi.mock("@/app/actions", () => ({}));
vi.mock("@/app/email-actions", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
import { HostRoom } from "@/components/screens/HostRoom";
import { CloseEmailStatus } from "@/components/screens/CloseEmailStatus";
import { HostRooms } from "@/components/screens/HostRooms";
import { FeedPages } from "@/components/screens/FeedPages";
import { ModeratedQuestions } from "@/components/screens/ModeratedQuestions";
import { TabLink } from "@/components/kit/RoomShell";
import { MODERATION_CHOICES, moderationSummary } from "@/lib/moderation-copy";
import { ROOM_RETENTION } from "@/lib/organization-retention";
import { rankQuestions } from "@/lib/question-order";
import type { Question } from "@/lib/rooms";

const props: ComponentProps<typeof HostRoom> = {
  room: { id: "room-a", code: "ABC123", name: "Workshop", description: null, status: "open", here: 3,
    cap: 100, questionCount: 4, waiting: 1, answered: 1, moderated: true, openFor: "01:00", createdAt: "2026-09-16T10:00:00Z",
    openedAt: "2026-09-16T10:00:00Z", startsAt: null, startsTz: null, closedOn: null,
    closedAt: null, purgeNote: null, joinedTotal: 4 },
  report: null, surveys: [], questions: [], options: { sort: "top", cursor: null }, nextCursor: null,
  workspace: { organization: "org-a", label: "Organization", plan: "Free", activeRoomLimit: 1, participantCap: 100, role: "moderator",
    canManage: false, canTokens: false, canBilling: false, invoicesEnabled: true, canModerate: false, canSurvey: false, canBan: false },
  code: { url: "https://askone.example/r/ABC123", path: "", size: 21, quiet: 4, png: "" },
  emailSent: false, emailConfigured: false, canRetryEmail: false,
};
const html = (overrides: Partial<ComponentProps<typeof HostRoom>> = {}) => renderToStaticMarkup(createElement(HostRoom, { ...props, ...overrides }));
const question = (id: string, overrides: Partial<Question> = {}): Question => ({
  id, text: id, answer: null, answeredAt: null, status: "approved", pinned: false, votes: 0, byName: null,
  mine: false, voted: false, createdAt: "2026-09-16T10:00:00Z", participantId: "participant-a", ...overrides,
});
const questions = [question("Answered", { status: "answered", votes: 50 }), question("Lowest", { votes: 1 }),
  question("Hidden canary", { status: "hidden", votes: 999 }), question("Pinned", { pinned: true }),
  question("Pending canary", { status: "pending" }), question("Highest", { votes: 20 })];
const rows = (markup: string) => [...markup.matchAll(/class="qrow__text">([^<]+)</g)].map(match => match[1]);

describe("member question views", () => {
  it.each(["approved", "pending", "answered"] as const)("gates Move on an Earlier row (%s) by open session and moderation permission", status => {
    const past = question("Past question", { status });
    const earlier = { questionCount: 1, nextCursor: null, groups: [{ sessionId: "past", startedAt: past.createdAt,
      questionCount: 1, answered: Number(status === "answered"), questions: [past] }] };
    const menu = (canModerate: boolean, roomStatus: "open" | "closed", currentSessionId: string | null) =>
      html({ earlier, view: "earlier", workspace: { ...props.workspace, canModerate },
        room: { ...props.room, status: roomStatus, currentSessionId } });
    const move = "Move to the current session";
    const open = menu(true, "open", "now");
    expect(open).toContain(move);
    expect(open).toContain("Delete question…");
    const closed = menu(true, "closed", "now");
    expect(closed).toContain("Delete question…");
    expect(closed).not.toContain(move);
    expect(menu(true, "open", null)).not.toContain(move);
    expect(menu(true, "open", "past")).not.toContain(move);
    expect(menu(false, "open", "now")).not.toContain(move);
  });

  it("reports only a closed admin’s reminder, independently of CSV, with no reminder retry", () => {
    const room = { ...props.room, status: "closed" as const };
    const workspace = { ...props.workspace, canManage: true };
    expect(html({ room, workspace, reminder: "sent" })).toContain("We emailed you a reminder to send answers.");
    const failed = html({ room, workspace, reminder: "unsent" });
    expect(failed).toContain("Your reminder to send answers wasn’t emailed.");
    expect(failed).not.toMatch(/Retry emailing|CSV copy/);
    expect(html({ room, workspace })).not.toContain("reminder");
    expect(html({ workspace, reminder: "sent" })).not.toContain("reminder");
    expect(html({ room, reminder: "sent" })).not.toContain("reminder");
  });

  it("only reports the host’s CSV copy of the Q&A when configured, even with an old sent receipt", () => {
    const status = (configured: boolean, sent: boolean, canRetry = true) =>
      renderToStaticMarkup(createElement(CloseEmailStatus, { code: "ABC123", configured, sent, canRetry }))
        .replaceAll("&amp;", "&");
    expect(status(false, false)).toBe("");
    expect(status(false, true)).toBe("");
    expect(status(true, true)).toContain("The host’s CSV copy of the Q&A was emailed.");
    expect(status(true, true)).not.toContain("<button");
    expect(status(true, false)).toContain("Email delivery of the host’s CSV copy of the Q&A is unconfirmed.");
    expect(status(true, false)).toContain("Retry emailing my CSV copy");
    expect(status(true, false, false)).not.toContain("<button");
  });

  it("limits Send to Moderate and shows waiting in both moderation views with question:moderate", () => {
    const workspace = { ...props.workspace, canModerate: true };
    const room = { ...props.room, status: "closed" as const };
    const marked = { ...question("Waiting"), emailWaiting: true };
    const page = { room, workspace, answersByEmail: true, emailQueueEnabled: true, questions: [question("Popular", { votes: 10, answer: "Yes." }), marked] };
    const moderator = html(page);
    expect(rows(moderator)).toEqual(["Waiting", "Popular"]);
    expect.soft(moderator).toContain("An admin sends written answers by email.");
    expect(moderator).toContain("Waiting for an answer by email");
    // B2 newcomer pass: in a closed room with every followed question approved, the
    // approval note sent the host looking for an Approve button that wasn't there.
    expect(moderator).not.toContain("Approve a waiting question");
    const awaitingApproval = html({ ...page, questions: [...page.questions, { ...question("Held", { status: "pending" }), emailWaiting: true }] });
    expect(awaitingApproval).toContain("Approve a waiting question before you comment.");
    expect(moderator).toMatch(/Other questions[\s\S]*qrow__text">Popular[\s\S]*Yes\./);
    expect(moderator).toContain("Wants an email answer");
    const managed = { ...page, workspace: { ...workspace, canManage: true } };
    const unavailable = html(managed);
    expect(unavailable).toContain("Sending answers by email isn’t available on this site.");
    expect(unavailable).not.toContain("Send 1 new answer");
    const admin = html({ ...managed, readyAnswers: { answers: 0, people: 0 } });
    expect(admin).toContain("choose Send answers by email. AskOne skips answers it has recorded as sent. You never see followers’ emails.");
    expect(admin).not.toContain("An admin sends");
    // B2 newcomer pass: with nothing ready, the instruction named a heading that had gone.
    expect(admin).toMatch(/Send answers by email<\/[^>]+>[\s\S]*No new answers to send/);
    expect(admin).not.toMatch(/Send \d+ new answer/);
    const rollback = html({ ...managed, answersByEmail: undefined, readyAnswers: { answers: 1, people: 1 } });
    expect(rollback).toContain("Send 1 new answer");
    expect(rollback).not.toContain('name="answersByEmail"');
    const history = { ...managed, view: "answered" as const, questions: [
      question("Written", { status: "answered", answer: "Yes.", votes: 10 }),
      { ...question("Spoken", { status: "answered", answer: " \t" }), emailWaiting: true },
    ] };
    const answered = html(history);
    expect.soft(rows(answered)).toEqual(["Spoken", "Written"]);
    expect(answered).toMatch(/Waiting for an answer by email[\s\S]*Spoken[\s\S]*Wants an email answer[\s\S]*Other questions/);
    expect(answered).toMatch(/Spoken[\s\S]*?<\/svg> Comment<\/button>/);
    expect(answered.match(/From the host/g)).toHaveLength(1);
    expect(answered).not.toMatch(/Approve a waiting question|AskOne skips answers|Send \d+ new answer/);
    expect(admin).toContain("Mark answered alone sends nothing.");
    // The admin switch itself names Wants an email answer even while off.
    const off = html({ ...history, emailQueueEnabled: false, answersByEmail: false });
    expect(off).toContain("Turning this off stops new follows");
    expect(off.split('data-section="settings"')[0]).not.toMatch(/Wants an email answer|qgroup/);
    for (const hidden of [html({ ...history, workspace, emailQueueEnabled: false, answersByEmail: false }), html({ ...page, view: "audience" }),
      html({ ...page, workspace: props.workspace }), html({ ...page, emailQueueEnabled: false, answersByEmail: false }),
      html({ ...page, emailQueueEnabled: false, answersByEmail: undefined })]) {
      expect(hidden).not.toMatch(/Wants an email answer|qgroup|An admin sends|AskOne skips answers/);
    }
    expect(html({ ...page, questions: [marked] })).not.toContain("Other questions");
    expect(html({ ...page, questions: [question("Ordinary")] })).not.toContain("qgroup");
    const open = html({ ...page, room: props.room });
    expect(rows(open)).toEqual(["Popular", "Waiting"]);
    expect(open).not.toContain("qgroup");
  });

  it("offers a switch only to a manager and gives a moderator the current state", () => {
    const workspace = { ...props.workspace, canManage: true };
    expect(html({ workspace })).not.toMatch(/answersByEmail|answers by email|answers-by-email/i);
    for (const answersByEmail of [true, false]) {
      const admin = html({ answersByEmail, workspace });
      expect(admin).toContain('role="switch"');
      expect(admin).toMatch(/People can follow their questions.*choose Send answers by email.*Turning this off stops new follows/);
      expect(admin).toContain('href="/docs/answers-by-email"');
      const moderator = html({ answersByEmail });
      expect(moderator).toContain("Answers by email");
      expect(moderator).toContain(answersByEmail ? ">On<" : ">Off<");
      expect(moderator).not.toContain('name="answersByEmail"');
    }
  });

  it("renders rare settings in a closed native disclosure after the working queue", () => {
    const markup = html({ workspace: { ...props.workspace, canManage: true } });
    expect(markup).toMatch(/<details class="panel panel--disclosure">/);
    expect(markup).toContain("Room settings");
    expect(markup.indexOf("Room settings")).toBeGreaterThan(markup.indexOf(">Questions</h2>"));
    expect(markup).not.toMatch(/<details[^>]+open/);
  });

  it.each(["moderate", "audience", "answered"] as const)("marks only the populated final %s page as the end", view => {
    const render = (items: Question[], atEnd: boolean) => renderToStaticMarkup(createElement(ModeratedQuestions, {
      code: "ABC123", questions: items, canModerate: true, canBan: true, atEnd, view,
    }));
    expect(render([], true)).not.toContain("ghostq");
    expect(render([], true)).not.toContain("empty__body");
    expect(render([], true)).not.toContain("feed-end");
    expect(render(questions, false)).not.toContain("feed-end");
    const end = render(questions, true);
    expect(end).toContain('class="feed-end"');
    expect(end).toContain(view === "audience" ? "visible to the room" : view === "answered" ? "every answered question" : "every question in this view");
    if (view === "moderate") expect(end).not.toContain("every question so far");
  });

  it("describes an empty Moderate queue even when answered history exists", () => {
    const markup = renderToStaticMarkup(createElement(ModeratedQuestions, {
      code: "ABC123", questions: [question("Already answered", { status: "answered" })],
      canModerate: true, canBan: true, atEnd: true, view: "moderate",
    }));
    expect(markup).toContain("The live queue is empty.");
    expect(markup).not.toContain("Nobody has asked yet.");
  });

  it("counts a scheduled live room once, and includes closed and upcoming automatic rooms", () => {
    const at = "2027-01-15T10:00:00Z";
    const scheduled = { ...props.room, startsAt: at, startsTz: "UTC", nextAutoOpenAt: at };
    const markup = renderToStaticMarkup(createElement(HostRooms, {
      open: [{ ...scheduled, status: "open" }],
      prepared: [{ ...scheduled, status: "prepared", code: "DEF456" },
        { ...scheduled, status: "prepared", code: "DEF457", nextAutoOpenAt: null }],
      reopening: [{ ...scheduled, status: "closed", code: "DEF458" }],
      closed: [], closedCount: 0, cursor: null, nextCursor: null,
      workspace: { ...props.workspace, activeRoomLimit: 3 },
    }));
    expect(markup).toContain("3 active rooms");
    expect(markup).toContain("Closed until next session");
    expect(markup.match(/Opens by itself/g)).toHaveLength(3);
    expect(markup).toContain("Manual · Jan 15, 10:00 · UTC");
  });

  it("uses Upcoming in the list and preserves singular room counts", () => {
    const room = { ...props.room, questionCount: 1, joinedTotal: 1, waiting: 0 };
    const markup = renderToStaticMarkup(createElement(HostRooms, {
      open: [room], prepared: [{ ...room, status: "prepared", code: "DEF456" }], closed: [], closedCount: 0,
      cursor: null, nextCursor: null, workspace: { ...props.workspace, canManage: true },
    }));
    expect(markup).toContain("Open an upcoming room from its console or schedule it under Next session.");
    expect(markup).toContain("A closed room is deleted automatically 30 days after it closes.");
    expect(markup).not.toMatch(/never brings deletion forward|Reopening cancels deletion|later session scheduled/);
    expect(markup).not.toMatch(/\bprepared\b/i);
    expect(markup).toContain('class="visually-hidden"> question</span>');
    expect(markup).toContain('class="visually-hidden"> participant</span>');
    expect(markup).not.toContain('table__stat--waiting');
    expect(markup).toContain('class="panel__count"');
    // Round 24: an Upcoming row's fourth cell is the moderation policy, never a
    // count, so its header and the cell's own phone label must be the same word.
    const upcoming = markup.slice(markup.indexOf(">Upcoming</h2>"));
    const head = upcoming.match(/<div class="table__head">.*?<\/div>/)?.[0] ?? "";
    expect(head).toContain(">Moderation</span>");
    expect(head).not.toContain(">Questions</span>");
    expect(upcoming).toContain('Held for review</span><span class="visually-hidden"> Moderation</span>');
  });
  it("keeps view navigation as a current-page link without asking Next to reset scroll", () => {
    for (const selected of [false, true]) {
      const link = TabLink({ selected, href: "/rooms/ABC123?view=audience", children: "Audience view" });
      expect(link.props).toMatchObject({ href: "/rooms/ABC123?view=audience", scroll: false,
        "aria-current": selected ? "page" : undefined });
      expect(renderToStaticMarkup(link)).toMatch(/^<a\b/);
    }
  });

  it("gives the open console's Q&A export the same ghost and icon treatment as its action neighbours", () => {
    const markup = html({ workspace: { ...props.workspace, canManage: true } });
    const link = [...markup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)]
      .find(([, attributes]) => attributes.includes('href="/rooms/ABC123/export"'));
    expect(link).toBeDefined();
    expect(link![1]).toContain("btn--ghost");
    expect(link![2]).toContain("lucide-download");
    expect(link![2]).toContain("Export Q&amp;A");
  });

  it.each(["prepared", "open", "closed"] as const)("gates %s name, moderation and schedule controls on room:manage", status => {
    for (const canManage of [false, true]) {
      const markup = html({ room: { ...props.room, status, name: "<script>text</script>" },
        nextSession: { startsAt: "2027-01-08T09:00:00Z", startsTz: "Europe/Warsaw", repeat: "2weeks",
          autoOpen: true, carryOver: false },
        workspace: { ...props.workspace, canManage, canModerate: !canManage } });
      expect(markup.includes('aria-label="Moderation mode"')).toBe(canManage);
      expect(markup.includes('aria-label="Room name"')).toBe(canManage && status === "prepared");
      expect(markup.includes('aria-label="Edit room name"')).toBe(canManage && status !== "prepared");
      expect(markup).not.toContain('>Starts (optional)</label>');
      expect(markup).toContain("Fri, Jan 8, 10:00 · every 2 weeks · opens by itself");
      expect(markup.includes('>Next session</label>')).toBe(canManage);
      expect(markup.includes("Save schedule")).toBe(canManage);
      expect(markup.includes("Remove schedule")).toBe(canManage);
      if (canManage) {
        // Native submission before hydration would navigate away from the editor.
        const editor = markup.match(/<form[^>]*aria-label="Next session schedule"[\s\S]*?<\/form>/)?.[0];
        expect(editor).toMatch(/<button[^>]*disabled=""[^>]*>Save schedule<\/button>/);
        expect(editor).toMatch(/<button[^>]*disabled=""[^>]*>Remove schedule<\/button>/);
        expect(editor).not.toMatch(/<(?:input|select)\b(?![^>]*disabled="")[^>]*>/);
      }
      expect(markup.includes("Add to calendar")).toBe(canManage);
      expect(markup).toContain("&lt;script&gt;text&lt;/script&gt;");
      // React emits its own form-replay script for prepared/open actions; the
      // user-supplied script must be escaped in the heading and visible value.
      expect(markup).not.toContain("<script>text</script>");
    }
  });

  const weekly = { startsAt: "2099-01-08T09:00:00Z", startsTz: "Europe/Warsaw", repeat: "week",
    autoOpen: true, carryOver: false } as const;
  const closed = { ...props.room, status: "closed", purgeNote: null } as const;

  it("keeps the invite and calendar link for a distant manual session in a closed room", () => {
    const workspace = { ...props.workspace, canManage: true };
    const manual = { ...weekly, autoOpen: false };
    for (const markup of [
      html({ room: closed, workspace, nextSession: manual }),
      html({ room: closed, workspace, nextSession: weekly }),
      html({ room: props.room, workspace, nextSession: manual }),
    ]) {
      expect(markup).not.toMatch(/before the next session|save to keep the room|deleted on /);
      expect(markup).toContain('type="datetime-local"');
      expect(markup).toContain("Save schedule");
      expect(markup).toContain("Remove schedule");
      expect(markup).toContain('aria-label="The invite"');
      expect(markup).toContain("Copy the invite");
      expect(markup).toContain('href="/rooms/ABC123/calendar"');
    }
  });

  it.each([true, false])("distinguishes an automatic opening from a manual one (can manage %s)", canManage => {
    const workspace = { ...props.workspace, canManage };
    const room = { ...props.room, status: "prepared" as const };
    const schedule = weekly;
    const automatic = html({ room, workspace, nextSession: schedule });
    expect(automatic).toContain("The room page tells people when asking opens.");
    expect(automatic).not.toMatch(/couldn’t open|didn’t open|If a slot is free|Choose a time before/);
    const manual = html({ room, workspace, nextSession: { ...schedule, autoOpen: false } });
    expect(manual).toContain(canManage ? "Nobody can join until you open the room."
      : "Nobody can join until an administrator opens the room.");
    expect(manual).not.toContain("Once a slot is free");
  });

  it.each([true, false])("explains when a closed room opens automatically (can manage %s)", canManage => {
    const workspace = { ...props.workspace, canManage };
    for (const repeat of ["week", "2weeks", "none"] as const) {
      const room = { ...closed, purgeNote: repeat === "none" ? "deleted in 29 days" : null };
      const markup = html({ room, workspace, nextSession: { ...weekly, repeat } });
      const [consoleBody, foot] = markup.split('class="page__foot"');
      expect(foot).toContain("The room reopens on the first visit at or after the start time.");
      expect(foot).not.toMatch(/delet|if it stays closed/i);
      expect(consoleBody).toContain("Opens again by itself on Thu, Jan 8 at 10:00, with the same code and link. Until then, people can read this session’s questions.");
      expect(consoleBody).not.toMatch(/first visit|counts as a visit/i);
      expect(foot.includes("You can reopen")).toBe(canManage);
      expect(foot.includes("read and export")).toBe(canManage);
      expect(foot).toContain("reopen the room by hand.");
      expect(markup).not.toMatch(/the room is deleted in \d+ days|before this room is deleted|set to reopen by itself/i);
      expect(markup).not.toContain("Choose a time before");
    }
  });

  it.each([true, false])("omits only the open footer's deletion sentence for a dated repeat (can manage %s)", canManage => {
    const workspace = { ...props.workspace, canManage };
    const controls = canManage
      ? "Closing stops questions, votes and survey answers. You can reopen the room."
      : "Only an administrator can close the room or reopen it by hand.";
    const foot = (nextSession?: typeof props.nextSession) => html({ workspace, nextSession })
      .split('class="page__foot">')[1].split("</p>")[0].replace(/<[^>]+>/g, "").trim();
    const ordinary = `${controls} ${ROOM_RETENTION}`;
    expect(foot()).toBe(ordinary);
    expect(foot({ ...weekly, repeat: "none" })).toBe(ordinary);
    expect(foot({ ...weekly, startsAt: null })).toBe(ordinary);
    expect(foot(weekly)).toBe(controls);
    expect(foot({ ...weekly, repeat: "2weeks", autoOpen: false })).toBe(controls);
  });

  it.each([true, false])("omits deletion for a manual repeat (can manage %s)", canManage => {
    for (const repeat of ["week", "2weeks"] as const) {
      const markup = html({ room: closed, workspace: { ...props.workspace, canManage },
        nextSession: { ...weekly, repeat, autoOpen: false } });
      const foot = markup.split('class="page__foot"')[1];
      expect(foot).toContain(canManage ? "You can reopen the room." : "Only an administrator can export it or reopen the room by hand.");
      expect(foot).not.toMatch(/delet|before then|reopens on the first visit/i);
    }
  });

  it("keeps the countdown for a manual one-off date", () => {
    const markup = html({ room: { ...closed, purgeNote: "deleted in 29 days" }, workspace: { ...props.workspace, canManage: true },
      nextSession: { ...weekly, repeat: "none", autoOpen: false } });
    expect(markup).toContain("and the room is deleted in 29 days. You can reopen it before then.");
    expect(markup).not.toMatch(/opens again by itself|reopens on the first visit/i);
  });

  it("ignores an older countdown if a manual repeat was saved between room and settings reads", () => {
    const markup = html({ room: { ...closed, purgeNote: "due for deletion" },
      nextSession: { ...weekly, autoOpen: false } });
    const foot = markup.split('class="page__foot"')[1];
    expect(foot).toContain("reopen the room by hand");
    expect(foot).not.toMatch(/delet|before then/i);
  });

  it.each([false, true])("explains both outcomes with carry-over checked=%s", carryOver => {
    const markup = html({ workspace: { ...props.workspace, canManage: true },
      nextSession: { ...weekly, carryOver } });
    expect(markup).toContain("Open the room by itself at this time");
    expect(markup).toContain("If it’s still open at the next start time, the new session starts anyway.");
    expect(markup).toContain("With carry-over on, approved and waiting questions move to the next session.");
    expect(markup).toContain("They keep their votes, comments, pins and original times.");
    expect(markup).toContain("With carry-over off, the next session starts with an empty list. Find past questions under Earlier.");
    expect(markup).not.toContain("Off: each session");
  });

  it("retains waiting counts after a manual send-back while automatic moderation is off", () => {
    const room = { ...props.room, moderated: false, waiting: 2 };
    const markup = html({ room });
    expect(markup).toContain("2 waiting");
    // The sentence itself lives in `moderation-copy`, so this pins that a
    // moderator who cannot change the mode is still told what it is — not a
    // particular wording, which the chooser now owns.
    expect(markup).toContain(moderationSummary("none"));
    const dashboard = renderToStaticMarkup(createElement(HostRooms, {
      open: [room], prepared: [], closed: [], closedCount: 0, cursor: null, nextCursor: null, workspace: props.workspace,
    }));
    expect(dashboard).toContain('<span class="table__stat-value">4</span><span class="visually-hidden"> questions</span>');
    expect(dashboard).toContain('<span class="table__stat table__stat--waiting"><span class="table__stat-value">2</span>');
    // Call 7 (owner, `2026-11-07`): a past room's waiting questions are history,
    // so the same count there carries no attention colour.
    const past = renderToStaticMarkup(createElement(HostRooms, {
      open: [], prepared: [], closed: [{ ...room, status: "closed" }], closedCount: 1, cursor: null, nextCursor: null, workspace: props.workspace,
    }));
    expect(past).toContain('<span class="table__stat"><span class="table__stat-value">2</span>');
    expect(past).not.toContain("table__stat--waiting");
  });

  it.each([false, true])("gates the switch exactly on canModerate=%s, independently of ban/manage", canModerate => {
    const markup = html({ workspace: { ...props.workspace, canModerate, canManage: !canModerate, canBan: !canModerate } });
    expect(markup.includes('aria-label="Question view"')).toBe(canModerate);
      expect(markup.includes("Audience view")).toBe(canModerate);
      expect(markup.includes("Answered (1)")).toBe(canModerate);
    expect(markup).toContain("Open as a participant");
    if (canModerate) {
      const participantLink = markup.match(/<a [^>]+>Open as a participant /)![0];
      expect(participantLink).toContain('href="https://askone.example/r/ABC123"');
      expect(participantLink).toContain('target="_blank"');
    }
  });

  it.each(["moderate", "audience", "answered"] as const)("keeps sort and the %s cursor only in its selected segment", view => {
    const markup = html({ view, options: { sort: "recent", cursor: "current-cursor" },
      workspace: { ...props.workspace, canModerate: true } });
    const nav = markup.match(/<nav class="tabs tabs--segmented"[\s\S]*?<\/nav>/)![0];
    const links = [...nav.matchAll(/<a ([^>]+)>([^<]+)<\/a>/g)].map(match => ({
      label: match[2], selected: match[1].includes('aria-current="page"'),
      query: new URL(match[1].match(/href="([^"]+)"/)![1].replaceAll("&amp;", "&"), "https://askone.example").searchParams,
    }));
    expect(links.map(link => link.label)).toEqual(["Moderate", "Audience view", "Answered (1)"]);
    for (const link of links) {
      const mode = link.label === "Moderate" ? "moderate" : link.label === "Audience view" ? "audience" : "answered";
      expect(link.selected).toBe(mode === view);
      expect(link.query.get("sort")).toBe("recent");
      expect(link.query.get("cursor")).toBe(mode === view ? "current-cursor" : null);
      expect(link.query.get("view")).toBe(mode === "moderate" ? null : mode);
    }
  });

  it.each(["moderate", "audience", "answered"] as const)("uses one Questions head and puts the participant action beneath the join link in %s", view => {
    const markup = html({ view, workspace: { ...props.workspace, canModerate: true } });
    const questionHead = markup.match(/<div class="panel__head"><h2 class="panel__title">Questions<[^]*?<\/nav><\/div><\/div>/)?.[0];
    expect(questionHead).toContain('aria-label="Question view"');
    expect(questionHead).not.toContain("Open as a participant");
    expect(markup).not.toContain("shows public questions in the same order");
    expect(markup.indexOf("Open as a participant")).toBeLessThan(markup.indexOf(">Questions</h2>"));
    const closed = html({ view, room: { ...props.room, status: "closed" }, workspace: { ...props.workspace, canModerate: true } });
    expect(closed).toContain("Read the Q&amp;A");
    expect(closed).not.toContain("Open as a participant");
  });

  it("defaults to Moderate with pending, independently gated verbs/ban, and no hidden rows", () => {
    const markup = renderToStaticMarkup(createElement(ModeratedQuestions, { code: "ABC123", questions, canModerate: true, canBan: true }));
    expect(rows(markup)).toEqual(["Pending canary", "Pinned", "Highest", "Lowest"]);
    // A waiting row's gutter is a mark, not "··", which read as a glitch
    // (design review `2026-11-06`); the phone uses the same glyph.
    expect(markup).toMatch(/<span class="qrow__rank"><svg[^>]*lucide-hourglass/);
    expect(markup).not.toContain("··");
    expect(markup).toContain("Approve");
    // Call 4 (owner, `2026-11-07`): Approve is the waiting row's one small
    // primary; Reject stays the plain secondary beside it.
    expect(markup).toMatch(/<button[^>]*class="btn btn--primary btn--sm[^"]*"[^>]*>(?:(?!<\/button>).)*Approve<\/button>/);
    expect(markup).not.toMatch(/<button[^>]*class="btn btn--primary[^"]*"[^>]*>(?:(?!<\/button>).)*Reject<\/button>/);
    // Only while the room takes questions: a closed console's primary is
    // Reopen, so there Approve stays the plain action it was.
    const closedMarkup = renderToStaticMarkup(createElement(ModeratedQuestions, { code: "ABC123", questions, canModerate: true, canBan: true, closed: true }));
    expect(closedMarkup).toContain("Approve");
    expect(closedMarkup).not.toMatch(/<button[^>]*class="btn btn--primary[^"]*"[^>]*>(?:(?!<\/button>).)*Approve<\/button>/);
    expect(markup).toContain("Mark answered");
    expect(markup).toContain('aria-label="More actions"');
    expect(markup).not.toContain("Hidden canary");
  });

  it("audience rows retain public ranks/counts without pending, hidden, verbs or a ban menu", () => {
    const markup = renderToStaticMarkup(createElement(ModeratedQuestions, { code: "ABC123", questions, canModerate: true, canBan: true, view: "audience" }));
    expect(rows(markup)).toEqual(["Pinned", "Highest", "Lowest"]);
    expect([...markup.matchAll(/class="qrow__rank">(\d+)</g)].map(match => match[1])).toEqual(["01", "02", "03"]);
    for (const forbidden of ["Pending canary", "Hidden canary", "Approve", "Reject", "Mark answered", "Send back", "More actions"]) expect(markup).not.toContain(forbidden);
    // Call 4: on a member's screen nobody votes, so the column is the count as
    // text — no button, no disabled control a screen reader announces as one.
    expect(markup.match(/<span class="vote vote--count">/g)).toHaveLength(3);
    expect(markup).not.toMatch(/<button[^>]*class="vote/);
    expect(markup).toContain('<b>20</b><span class="visually-hidden"> votes</span>');
  });

  it("puts answered questions in their own full-detail moderation view", () => {
    const markup = renderToStaticMarkup(createElement(ModeratedQuestions, { code: "ABC123", questions, canModerate: true, canBan: true, view: "answered" }));
    expect(rows(markup)).toEqual(["Answered"]);
    expect(markup).toContain("Mark unanswered");
    expect(markup).toContain("Ban participant");
    expect(markup).not.toMatch(/Pending canary|Pinned|Highest|Lowest|Hidden canary/);
  });

  it("retains participant:ban without question:moderate in the ordinary member view", () => {
    const markup = renderToStaticMarkup(createElement(ModeratedQuestions, { code: "ABC123", questions: [questions[1]], canModerate: false, canBan: true }));
    expect(markup).toContain('aria-label="More actions"');
    expect(markup).toContain("Ban participant");
    expect(markup).not.toContain("Mark unanswered");
    expect(markup).not.toContain("Delete question…");
    // Since phase 016 the `…` also carries Delete for question:moderate, so the
    // ban is asserted by its own label rather than by the menu's presence.
    const moderationOnly = renderToStaticMarkup(createElement(ModeratedQuestions, { code: "ABC123", questions: [questions[0]], canModerate: true, canBan: false, view: "answered" }));
    expect(moderationOnly).toContain("Mark unanswered");
    expect(moderationOnly).toContain("Delete question…");
    expect(moderationOnly).not.toContain("Ban participant");
  });

  // Round 8's Low, pinned where it ships. The recovery list is the only place a
  // visitor whose every question the model hides ever appears — the queue view
  // is pending + approved — so a recovery row with no ban menu means that
  // visitor cannot be banned from the product at all. Rendered with an empty
  // main queue on purpose, and the `canBan: false` half proves the assertion
  // discriminates. Since phase 016 the row's `…` also holds Delete, so the ban
  // is asserted by its own label.
  it("offers the ban on AI-rejected rows, the only place some visitors ever appear", () => {
    const rejectedRow = [question("Rejected by the model", { status: "hidden", moderationSource: "ai" })];
    const render = (canBan: boolean) => renderToStaticMarkup(createElement(ModeratedQuestions, {
      code: "ABC123", questions: [], aiRejectedQuestions: rejectedRow, aiRejectedCount: 1,
      canModerate: true, canBan,
    }));
    expect(render(true)).toContain("Rejected by AI (1)");
    expect(render(true)).toContain("Approve");
    expect(render(true)).toContain("Ban participant");
    expect(render(false)).toContain("Rejected by AI (1)");
    expect(render(false)).not.toContain("Ban participant");
  });

  it("uses Recent ordering and plain-text escaping in audience rows", () => {
    const items = [question("Old pinned", { pinned: true }), question("<script>new</script>", { createdAt: "2026-09-16T11:00:00Z" })];
    const markup = renderToStaticMarkup(createElement(ModeratedQuestions, { code: "ABC123", questions: items, canModerate: true, canBan: true, view: "audience", sort: "recent" }));
    expect(rows(markup)).toEqual(["&lt;script&gt;new&lt;/script&gt;", "Old pinned"]);
    expect(markup).not.toContain("<script>");
  });

  it("keeps equal ranked questions in server order without mutating the source", () => {
    const items = [question("First tie"), question("Second tie")];
    const result = rankQuestions(items, "top");
    expect(result.map(q => q.id)).toEqual(["First tie", "Second tie"]);
    expect(result).not.toBe(items);
    expect(items.map(q => q.id)).toEqual(["First tie", "Second tie"]);
  });
});

describe("question pagination", () => {
  it.each(["top", "recent"] as const)("keeps audience and %s on first/next links and escapes the opaque cursor", sort => {
    const nextCursor = '{"time":"123&456","id":"next"}';
    const markup = renderToStaticMarkup(createElement(FeedPages, { base: "/rooms/ABC123", cursor: "previous", nextCursor, sort, view: "audience" }));
    const urls = [...markup.matchAll(/href="([^"]+)"/g)].map(match => new URL(match[1].replaceAll("&amp;", "&"), "https://askone.example"));
    expect(urls).toHaveLength(2);
    for (const url of urls) {
      expect(url.searchParams.get("sort")).toBe(sort);
      expect(url.searchParams.get("view")).toBe("audience");
    }
    expect(urls.map(url => url.searchParams.get("cursor"))).toEqual([null, nextCursor]);
  });

  it("keeps the answered view on its pager", () => {
    const markup = renderToStaticMarkup(createElement(FeedPages, { base: "/rooms/ABC123", cursor: null, nextCursor: "next", view: "answered" }));
    expect(markup).toContain("view=answered");
  });

  it("keeps the public Live view on its pager", () => {
    const markup = renderToStaticMarkup(createElement(FeedPages, { base: "/r/ABC123", cursor: null, nextCursor: "next", sort: "recent", view: "audience" }));
    expect(markup).toContain('href="/r/ABC123?sort=recent&amp;view=audience&amp;cursor=next"');
  });

  it("passes audience mode, current sort and cursors from the console into its pager", () => {
    const markup = html({ view: "audience", options: { sort: "recent", cursor: "current" }, nextCursor: "next" });
    expect(markup).toContain('href="/rooms/ABC123?sort=recent&amp;view=audience&amp;cursor=next"');
    expect(markup).toContain('href="/rooms/ABC123?sort=recent&amp;view=audience"');
  });
});

describe("member Bar organization switcher", () => {
  it.each([[false, false], [true, false], [false, true], [true, true]])("canManage=%s, canTokens=%s registers custom pages in both screens", (canManage, canTokens) => {
    const workspace = { ...props.workspace, canManage, canTokens };
    const dashboard = renderToStaticMarkup(createElement(HostRooms, { open: [], prepared: [], closed: [], closedCount: 0, cursor: null, nextCursor: null, workspace }));
    for (const markup of [dashboard, html({ workspace })]) {
      expect(markup).toContain(`data-can-manage="${String(canManage)}"`);
      expect(markup).toContain(`data-can-tokens="${String(canTokens)}"`);
      expect(markup).not.toContain('aria-label="Settings"');
      expect(markup).not.toContain('/rooms/members');
      expect(markup).not.toContain('/rooms/settings');
      expect(markup).toContain("Workshop team");
      expect(markup).not.toContain('class="bar__meta"');
      expect(markup).not.toMatch(/>\s*(?:Workspace|Organization|Member)\s*</);
    }
  });
});

/* Round 10 read the gate-12 repair, found nothing wrong with it, and named the
   one thing its subject left unpinned: nothing held together *how* this console
   refuses a moderation segment and *whether that refusal is painted*. Both
   halves are here because neither is worth anything alone — a segment refused by
   attribute that nothing paints looks live, and a painted rule whose call site
   went back to the native property paints nothing.

   The second direction is not hypothetical. K2 rewrote this control as a chooser
   and used a real `disabled`, which the browser blurs the instant it is set — so
   `showModal()` had nothing to record and both Escape and Cancel dropped a
   keyboard user at the top of the document. Nothing went red until gate 12
   reached the authenticated mile, twenty minutes in; gates 9, 10 and 11 each
   died earlier and never saw it. A static render says it in milliseconds.
   (`2026-09-20`.) */
describe("the moderation chooser on this console", () => {
  /** Every option's opening button tag, in rendered order, with the title the
   *  host reads. Proving the locator finds three is what stops the absences
   *  below being vacuous (`§ 1.6`): a regex that matches nothing would
   *  otherwise certify a screen it never read. */
  function options(markup: string) {
    const start = markup.indexOf('aria-label="Moderation mode"');
    expect(start).toBeGreaterThan(-1);
    const found = [...markup.slice(start).matchAll(
      /<button ([^>]*class="choice__pick"[^>]*)>.*?class="choice__title"[^>]*>([^<>]*)</g)]
      .map(([, attributes, title]) => ({ title, attributes }));
    expect(found).toHaveLength(MODERATION_CHOICES.length);
    return found;
  }

  it("offers the three modes as an explained ladder, in one order everywhere", () => {
    const markup = html({ workspace: { ...props.workspace, canManage: true } });
    // No review, machine review, human review — the order the owner asked for
    // (`2026-09-21`), which is not the order the enum declares.
    expect(options(markup).map(option => option.title))
      .toEqual(["No moderation", "AI moderation", "Human moderation"]);
    // The sentence is the control, not a footnote: a host choosing once, before
    // a room has had a single question in it, has nothing else to go on.
    for (const choice of MODERATION_CHOICES) expect(markup).toContain(choice.hint);
  });

  it("opens a confirmation from every option but the current one, and refuses by attribute", () => {
    const markup = html({ workspace: { ...props.workspace, canManage: true } });
    const picked = options(markup);
    // The positive half, and the reason the negative half below matters: two of
    // the three options open a dialog, which is what obliges this control to
    // hand focus back to the button that opened it.
    expect(picked.filter(option => option.attributes.includes('aria-haspopup="dialog"'))).toHaveLength(2);
    for (const { title, attributes } of picked) {
      // A real `disabled` is blurred by the browser the instant it is set, so
      // `showModal()` records nothing to return to and both Escape and Cancel
      // drop a keyboard user at the top of the document. K2 made exactly that
      // substitution and nothing went red until gate 12 reached the
      // authenticated mile, twenty minutes in; a static render says it in
      // milliseconds. (`2026-09-20`.)
      expect(attributes, `${title} must stay focusable for the dialog's focus return`)
        .not.toContain('disabled=""');
    }
  });


  it("names each option by its title alone, and describes it by its sentence", () => {
    const markup = html({ workspace: { ...props.workspace, canManage: true } });
    for (const { title, attributes } of options(markup)) {
      // An accessible name is computed from the whole subtree, so the hint —
      // which must stay *inside* the button, or tapping the sentence would not
      // pick the option — lands in the name unless `aria-labelledby` overrides
      // it. `aria-describedby` alone does not: it adds a description and leaves
      // the name a paragraph long, which is what a screen-reader user hears on
      // every pass through the group and what every `getByRole("button",
      // { name })` in the suite would then have to spell out.
      const labelledBy = /aria-labelledby="([^"]+)"/.exec(attributes)?.[1];
      const describedBy = /aria-describedby="([^"]+)"/.exec(attributes)?.[1];
      expect(labelledBy, `${title} must be named by an element, not its subtree`).toBeTruthy();
      expect(describedBy).toBeTruthy();
      expect(labelledBy).not.toBe(describedBy);
      const named = markup.match(new RegExp(`id="${labelledBy}"[^>]*>([^<]*)`))?.[1];
      const described = markup.match(new RegExp(`id="${describedBy}"[^>]*>([^<]*)`))?.[1];
      expect(named).toBe(title);
      expect(described).toBe(MODERATION_CHOICES.find(choice => choice.title === title)?.hint);
    }
  });

  it("is painted refused by the same rule that paints a natively disabled one", () => {
    const kit = parse(readFileSync(new URL("../../design/kit.css", import.meta.url), "utf8"));
    const refusals: Rule[] = [];
    kit.walkRules(rule => {
      if (!rule.selectors.some(selector => selector.startsWith(".choice__pick"))) return;
      if (/:disabled|\[aria-disabled/.test(rule.selector)) refusals.push(rule);
    });
    // One rule, so an edit cannot touch one form and leave the other behind —
    // and both forms ship: the console refuses by attribute (above) while the
    // New room form, which opens no dialog, uses the native property.
    expect(refusals).toHaveLength(1);
    expect(refusals[0].selector).toContain(":disabled");
    expect(refusals[0].selector).toContain('aria-disabled="true"');
    const declared = Object.fromEntries(refusals[0].nodes
      .filter((node): node is Declaration => node.type === "decl")
      .map(node => [node.prop, node.value]));
    // `not-allowed` is what outranks `:where(.screen button)`; the opacity is
    // what makes a refused row read as refused without a second colour token.
    expect(declared).toMatchObject({ cursor: "not-allowed" });
    expect(declared.opacity).toBeDefined();
  });
});
