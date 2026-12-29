import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PERMISSIONS_BY_ROLE, type Caller } from "@/lib/authz";
import type { resolveRoom } from "@/lib/rooms";
import { engagementLabel, roomReport } from "@/lib/room-report";
import { MAX_SURVEYS_PER_SESSION } from "@/lib/limits";

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/app/actions", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: mocks.rpc }) }));
import { roomReportForRoom } from "@/lib/member-room-report";
import { listSurveys } from "@/lib/member-surveys";
import { RoomReport } from "@/components/screens/RoomReport";

// Real authorization, schema and server-rendered markup. Only aggregate SQL is
// mocked; the existing integration suite proves its math and current-vote model.
const resolved = {
  room: { id: "00000000-0000-4000-8000-000000000001", code: "ABC123" },
  workspace: { id: "workspace-a", kind: "organization", clerk_org_id: "org-a" },
} as NonNullable<Awaited<ReturnType<typeof resolveRoom>>>;
const member: Caller = { userId: "user-a", orgId: "org-a", orgRole: "org:moderator" };
const survey = { kind: "choice", correctOptionId: null,
  id: "00000000-0000-4000-8000-000000000002", question: "Private question", mode: "single", status: "closed", position: 1, resultsPublic: false,
  respondents: 3, options: [
    { id: "00000000-0000-4000-8000-000000000003", label: "A", position: 1, count: 2 },
    { id: "00000000-0000-4000-8000-000000000004", label: "B", position: 2, count: 1 },
  ],
};
const report = {
  participants: 4, engaged: 3, engagedPercent: 75,
  questions: { approved: 1, answered: 2, waiting: 3, hidden: 4 },
  upvotes: 5, askers: 2, votingNow: 1, surveys: [survey],
};
beforeEach(() => { vi.clearAllMocks(); mocks.rpc.mockResolvedValue({ data: report, error: null }); });

describe("member report boundary", () => {
  it("authorizes the resolved room before one aggregate query, including private survey counts", async () => {
    expect(await roomReportForRoom(resolved, member)).toEqual(report);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("room_session_report", { p_room_id: resolved.room.id, p_workspace_id: resolved.workspace.id });
  });

  it("refuses another workspace and roles without room:read before SQL", async () => {
    for (const caller of [{ ...member, orgId: "org-b" }, { ...member, orgRole: "org:member" }]) {
      await expect(roomReportForRoom(resolved, caller)).rejects.toThrow("Not allowed: room:read");
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("does not couple report reads to survey management or weaken listSurveys", async () => {
    const original = PERMISSIONS_BY_ROLE.moderator;
    try {
      PERMISSIONS_BY_ROLE.moderator = ["room:read"];
      expect(await roomReportForRoom(resolved, member)).toEqual(report);
      await expect(listSurveys(resolved, member)).rejects.toThrow("Not allowed: survey:manage");
      PERMISSIONS_BY_ROLE.moderator = ["survey:manage"];
      await expect(roomReportForRoom(resolved, member)).rejects.toThrow("Not allowed: room:read");
      expect(mocks.rpc).toHaveBeenCalledTimes(1);
    } finally { PERMISSIONS_BY_ROLE.moderator = original; }
  });

  it("propagates a failed aggregate rather than showing a zero report", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "PT404", message: "room_not_found" } });
    await expect(roomReportForRoom(resolved, member)).rejects.toEqual({ code: "PT404", message: "room_not_found" });
  });
});

describe("report DTO and display", () => {
  it("strips identities and unknown nested fields while preserving private counts", () => {
    expect(roomReport.parse({ ...report, token_hash: "SECRET", participant_ids: ["SECRET"],
      questions: { ...report.questions, bodies: ["SECRET"] },
      surveys: [{ ...survey, answers: ["SECRET"], options: survey.options.map(option => ({ ...option, participant_ids: ["SECRET"] })) }],
    })).toEqual(report);
  });

  it.each([
    { participants: "4" }, { engaged: -1 }, { engaged: 5 }, { engagedPercent: 101 }, { engagedPercent: null },
    { upvotes: 1.5 }, { askers: undefined }, { votingNow: Infinity },
    { questions: { approved: 1, answered: 2, waiting: 3 } },
    { surveys: [{ ...survey, respondents: "3" }] },
    { surveys: [{ ...survey, options: survey.options.map(option => ({ ...option, count: -1 })) }] },
  ])("rejects malformed report data %j", invalid => {
    expect(roomReport.safeParse({ ...report, ...invalid }).success).toBe(false);
  });

  it("keeps earlier sessions in room-wide survey reads beyond one session's allowance", async () => {
    const surveys = Array.from({ length: MAX_SURVEYS_PER_SESSION + 1 }, (_, i) => ({ ...survey, position: i + 1 }));
    mocks.rpc.mockResolvedValue({ data: { surveys }, error: null });
    expect(roomReport.parse({ ...report, surveys }).surveys).toEqual(surveys);
    expect(await listSurveys(resolved, member)).toEqual(surveys);
    mocks.rpc.mockResolvedValue({ data: { ...report, surveys }, error: null });
    await expect(roomReportForRoom(resolved, member)).rejects.toThrow();
  });

  it("renders an em dash for no denominator and preserves a real zero engagement percentage", () => {
    const empty = roomReport.parse({ participants: 0, engaged: 0, engagedPercent: null,
      questions: { approved: 0, answered: 0, waiting: 0, hidden: 0 }, upvotes: 0, askers: 0, votingNow: 0, surveys: [] });
    const html = renderToStaticMarkup(createElement(RoomReport, { report: empty, code: "ABC123", canSurvey: false }));
    expect(html).toContain('class="meter__value">—</b>');
    expect(html).toContain("0 of 0 engaged");
    expect(html).not.toContain("0%");
    expect(html).toContain("No surveys in this session.");
    expect(engagementLabel({ participants: 4, engagedPercent: 0 })).toBe("0%");
    expect(engagementLabel({ participants: 3, engagedPercent: 100 / 3 })).toBe("33%");
    expect(roomReport.safeParse({ ...empty, engagedPercent: 0 }).success).toBe(false);
  });

  it("renders private totals without duplicating the console's shared export controls", () => {
    const html = renderToStaticMarkup(createElement(RoomReport, { report: roomReport.parse(report), code: "ABC123", canSurvey: false }));
    expect(html).toContain('aria-labelledby="room-report-title"');
    expect(html).toContain("3 of 4 engaged");
    expect(html).toContain("75%");
    expect(html).toContain("3 answered");
    expect(html).toContain('aria-label="2 votes, 67%"');
    expect(html).toContain('aria-label="1 vote, 33%"');
    expect(html).toContain(`id="report-survey-${survey.id}"`);
    expect(html).not.toContain(`id="survey-${survey.id}"`);
    expect(html).not.toContain("<button");
    // Export gating is exercised on the real closed console in host-report and
    // room-actions: Report no longer carries a second permission surface.
    expect(html).not.toContain('/export');
  });

  it("refuses an unlaunched draft only in the closed session Report", async () => {
    const data = { ...report, surveys: [{ ...survey, status: "draft", respondents: 0,
      options: survey.options.map(option => ({ ...option, count: 0 })) }] };
    expect(roomReport.parse(data)).toEqual(data);
    mocks.rpc.mockResolvedValue({ data, error: null });
    await expect(roomReportForRoom(resolved, member)).rejects.toThrow();
  });

  it("renders survey question and option HTML as text", () => {
    const text = '<script>alert("report")</script>';
    const data = roomReport.parse({ ...report, surveys: [{ ...survey, question: text, options: survey.options.map(option => ({ ...option, label: text })) }] });
    const html = renderToStaticMarkup(createElement(RoomReport, { report: data, code: "ABC123", canSurvey: false }));
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script");
  });
});
