import { readFileSync } from "node:fs";
import { parse, type Declaration, type Rule } from "postcss";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Owner, `2026-12-05`, in a live room of 72 questions: the second page
// numbered its rows from 01 again, and the "Next questions" button sat on the
// panel's edge touching the last row. Real lists, pager and kit CSS; actions,
// Clerk and the router are inert.
vi.mock("@clerk/nextjs", () => ({ OrganizationSwitcher: () => null, UserButton: () => null, useClerk: () => ({ openOrganizationProfile: () => {} }) }));
vi.mock("@/components/screens/WorkspaceOrganizationSwitcher", () => ({ WorkspaceOrganizationSwitcher: () => null }));
vi.mock("@/app/actions", () => ({}));
vi.mock("@/app/email-actions", () => ({}));
vi.mock("@/lib/participant-call", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));

import { FeedPages } from "@/components/screens/FeedPages";
import { HostRoom } from "@/components/screens/HostRoom";
import { ModeratedQuestions } from "@/components/screens/ModeratedQuestions";
import { RoomPage } from "@/components/screens/RoomPage";
import type { Question } from "@/lib/rooms";

const keys = { bucket: 1, pin: 0, score: -1, time: "123456", id: "00000000-0000-4000-8000-000000000001" };
const afterFifty = (view: string) => JSON.stringify({ ...keys, view, ranked: 50 });
const question = (id: string, overrides: Partial<Question> = {}): Question => ({
  id, text: id, answer: null, answeredAt: null, status: "approved", pinned: false, votes: 0, byName: null,
  mine: false, voted: false, createdAt: "2026-12-05T10:00:00Z", participantId: null, ...overrides,
});
// Recent order is newest first, so the rows below render in this order.
const at = (minute: number) => `2026-12-05T10:${String(minute).padStart(2, "0")}:00Z`;
const secondPage = [question("First", { createdAt: at(9) }), question("Waiting", { status: "pending", createdAt: at(8) }),
  question("Second", { createdAt: at(7) })];
const ranks = (markup: string) => [...markup.matchAll(/class="qrow__rank">([^<]*)</g)].map(match => match[1]);

describe("a later page of questions", () => {
  it("goes on from the count its cursor carries in the moderator's list", () => {
    const markup = renderToStaticMarkup(createElement(ModeratedQuestions, {
      code: "ABC123", questions: secondPage, canModerate: true, canBan: true, sort: "recent", view: "moderate", rankFrom: 50,
    }));
    expect(ranks(markup)).toEqual(["51", "", "52"]);
  });

  it("is numbered from the console's own cursor", () => {
    const markup = renderToStaticMarkup(createElement(HostRoom, {
      room: { id: "room-a", code: "ABC123", name: "Workshop", description: null, status: "open", here: 3,
        cap: 100, questionCount: 72, waiting: 1, answered: 0, moderated: true, openFor: "01:00", createdAt: at(0),
        openedAt: at(0), startsAt: null, startsTz: null, closedOn: null, closedAt: null, purgeNote: null, joinedTotal: 4 },
      report: null, surveys: [], questions: secondPage, options: { sort: "recent", cursor: afterFifty("moderate") }, nextCursor: null,
      workspace: { organization: "org-a", label: "Organization", plan: "Premium", activeRoomLimit: 10, participantCap: 1000, role: "admin",
        canManage: true, canTokens: true, canBilling: true, invoicesEnabled: true, canModerate: true, canSurvey: true, canBan: true },
      code: { url: "https://askone.example/r/ABC123", path: "", size: 21, quiet: 4, png: "" },
      emailSent: false, emailConfigured: false, canRetryEmail: false,
    }));
    expect(ranks(markup)).toEqual(["51", "", "52"]);
  });

  it("is numbered from the room page's cursor for the audience", () => {
    const markup = renderToStaticMarkup(createElement(RoomPage, {
      code: "ABC123", room: { code: "ABC123", name: "Workshop", status: "open", here: 2, cap: 100, questionCount: 72, branded: false, brand: null,
        moderated: true, openFor: "4 min", closedOn: null, startsAt: null, startsTz: null },
      questions: [question("First", { createdAt: at(9) }), question("Mine, waiting", { status: "pending", mine: true, createdAt: at(8) }),
        question("Second", { createdAt: at(7) })],
      view: "audience", answeredCount: 0, surveys: [], visitorName: null, hasVisitorCookie: false, banned: false, banExpiresAt: null, waitingOnModeration: 1,
      options: { sort: "recent", cursor: afterFifty("audience") }, nextCursor: null, demo: false, embed: false,
    }));
    expect(ranks(markup).filter(Boolean)).toEqual(["51", "52"]);
  });

  it("starts at 01 on the first page", () => {
    const markup = renderToStaticMarkup(createElement(ModeratedQuestions, {
      code: "ABC123", questions: secondPage, canModerate: true, canBan: true, sort: "recent", view: "moderate",
    }));
    expect(ranks(markup).filter(Boolean)).toEqual(["01", "02"]);
  });
});

describe("the question pager", () => {
  it("takes the rows' inset instead of sitting on the panel's edge", () => {
    const markup = renderToStaticMarkup(createElement(FeedPages, { base: "/r/ABC123", cursor: null, nextCursor: "next", view: "audience" }));
    expect(markup).toMatch(/^<nav class="feed-pages" aria-label="Question pages">/);
    const css = parse(readFileSync(new URL("../../design/kit.css", import.meta.url), "utf8"));
    const padding = (selector: string) => {
      const values: string[] = [];
      css.walkRules((rule: Rule) => {
        if (rule.selectors.includes(selector)) rule.walkDecls(/^padding/, (decl: Declaration) => { values.push(decl.value); });
      });
      return values;
    };
    // One value at every width, the same as a question row's, so the button
    // lines up with the row numbers above it.
    expect(padding(".feed-pages")).toEqual(["var(--s-4) var(--s-5)"]);
    expect(padding(".qrow")[0]).toBe("var(--s-4) var(--s-5)");
  });
});
