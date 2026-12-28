import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

vi.mock("@/components/screens/PublicLayout", () => ({ PublicLayout: ({ children }: { children: ReactNode }) => children }));
vi.mock("@clerk/nextjs", () => ({ PricingTable: () => null }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import LeanCoffeePage, { metadata as leanCoffee } from "@/app/lean-coffee/page";
import { DOCS_GUIDES, DOCS_INTEGRATIONS } from "@/lib/docs";
import { LEAN_COFFEE } from "@/lib/room-discussion";
import PollsPage, { metadata as polls } from "@/app/polls/page";
import AiModerationPage, { metadata as moderation } from "@/app/ai-moderation/page";
import CustomBrandingPage, { metadata as branding } from "@/app/custom-branding/page";
import sitemap from "@/app/sitemap";
import { AI_MODERATION_MEASUREMENT } from "@/components/screens/Landing";
import { PERMISSIONS_BY_ROLE } from "@/lib/authz";
import { BRAND_SCHEMES } from "@/lib/brand-scale";
import { BRAND_OPTIONS, PREMIUM_BRANDING_OFFER } from "@/lib/branding";
import { MODERATION_CHOICES } from "@/lib/moderation-copy";
import { moderationRequest, nameModerationRequest, moderationStatus, wordCloudModerationRequest } from "@/lib/moderation-ai";
import { FREE, PREMIUM } from "@/lib/plan";
import { screenBatch } from "@/lib/surveys";
import { surveyInput } from "@/lib/validation";
import { headings, links, markup, normalise, source, text } from "./support/docs";

describe("product-page claims", () => {
  it("links Lean Coffee to the guides for each job and opens the preset and configured demo", () => {
    vi.stubEnv("DEMO_ROOM_CODE", "ABC123");
    try {
      const html = markup(LeanCoffeePage);
      const jobs = ["/docs/open-a-room", "/docs/invite-participants", "/docs/moderation", "/docs/close-a-room",
        "/docs/zoom", "/docs/meet"];
      const guides = [...DOCS_GUIDES, ...DOCS_INTEGRATIONS].filter(g => jobs.includes(g.href));
      expect(guides.map(g => g.href)).toEqual(jobs);
      expect(links(html).filter(link => link.startsWith("/docs/"))).toEqual(jobs);
      for (const guide of guides) expect(text(html)).toContain(guide.title);
      expect(links(html).filter(link => normalise(link) === LEAN_COFFEE.href)).toHaveLength(2);
      expect(links(html).filter(link => link === "/r/ABC123")).toHaveLength(2);
      expect(text(html)).toContain(`up to ${FREE.participantCap} people per room`);
      expect(text(html)).toContain(`${FREE.activeRoomLimit} active rooms at once`);
      vi.stubEnv("DEMO_ROOM_CODE", "");
      expect(links(markup(LeanCoffeePage)).some(link => link.startsWith("/r/"))).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("sells the accepted survey types, rating scales and quiz key disclosure", () => {
    const page = text(markup(PollsPage));
    const base = { question: "Example", resultsPublic: true };
    const rating = { ...base, kind: "rating", mode: "single", ratingMinLabel: "", ratingMaxLabel: "" };
    const ranges = Array.from({ length: 11 }, (_, i) => i).filter(range => surveyInput.safeParse({ ...rating, range }).success);
    expect(ranges).toHaveLength(2);
    expect(page).toContain(`a ${ranges[0]}- or ${ranges[1]}-point scale`);
    const choice = { ...base, kind: "choice", options: ["A", "B"] };
    for (const mode of ["single", "multiple"]) expect(surveyInput.safeParse({ ...choice, mode, correctOption: null }).success).toBe(true);
    expect(surveyInput.safeParse({ ...choice, mode: "single", correctOption: 0 }).success).toBe(true);
    expect(surveyInput.safeParse({ ...choice, mode: "multiple", correctOption: 0 }).success).toBe(false);
    expect(surveyInput.safeParse({ ...base, kind: "word_cloud", mode: null }).success).toBe(true);
    expect(page).toMatch(/Choice poll.*pick one answer or several.*Rating.*Word cloud.*Quiz.*one correct answer in a single-choice poll.*Share the results after closing to show the answer/);
    expect(source("src/lib/surveys.ts")).toMatch(/const key = survey.status === "closed"/);
  });

  it("reflects the live batch, results visibility and the admin-only CSV", () => {
    const html = markup(PollsPage);
    const page = text(html);
    const live = { status: "live", closedAt: null } as const;
    const closed = { status: "closed", closedAt: "2026-01-01T10:00:00Z" } as const;
    expect(screenBatch([live, { ...live }, closed])).toEqual([live, live]);
    expect(screenBatch([closed, { ...closed, closedAt: "2025-01-01T10:00:00Z" }])).toEqual([closed]);
    expect(page).toContain("Run several surveys live in one room, alongside Q&A.");
    expect(page).toMatch(/answered a live poll, quiz or rating.*totals on their phones.*word clouds grow live on both phones and the wall/);
    expect(page).toMatch(/When no survey is live, the most recently closed set.*on phones and on the wall/);
    expect(source("src/lib/surveys.ts")).toContain('survey.status === "live" && !includeLiveTotals && survey.mine.length === 0 ? "withheld"');
    expect(source("src/app/rooms/[code]/export/surveys/route.ts")).toContain('hasPermission(resolved.workspace, caller, "room:manage")');
    expect(PERMISSIONS_BY_ROLE.admin).toContain("room:manage");
    expect(PERMISSIONS_BY_ROLE.moderator).not.toContain("room:manage");
    expect(page).toMatch(/Report gives members the survey counts, including results kept private.*administrators can export the aggregate results as CSV/);
    expect(links(html)).toEqual(expect.arrayContaining(["/docs/publish-a-survey", "/docs/survey-results"]));
  });

  it("reuses all three host choices and shows the actual question outcomes", () => {
    const html = markup(AiModerationPage);
    const page = text(html);
    for (const choice of MODERATION_CHOICES) {
      expect(page).toContain(choice.title);
      expect(page).toContain(normalise(choice.hint));
    }
    expect(source("src/components/screens/OpenRoomForm.tsx")).toContain('useState<ModerationMode>("ai")');
    expect(page).toMatch(/AI moderation is the default.*without someone watching every question.*every plan within fair use/);
    const verdict = { kind: "answered", confidence: 1, probability: 1, model: "fixture" } as const;
    expect(moderationStatus({ ...verdict, verdict: "accept" })).toBe("approved");
    expect(moderationStatus({ ...verdict, verdict: "reject" })).toBe("hidden");
    expect(moderationStatus({ kind: "unavailable", reason: "network" })).toBe("pending");
    const roomPage = source("src/components/screens/RoomPage.tsx");
    const refusal = roomPage.match(/<Chip>(Not accepted[^<]+)<\/Chip>/)?.[1];
    expect(refusal).toBeTruthy();
    expect(page).toMatch(/Published.*appears on phones.*Waiting for a person.*Only its asker sees it.*Not accepted/);
    expect(page).toContain(`The asker sees "${refusal}" A moderator can review and approve it.`);
    expect(PERMISSIONS_BY_ROLE.moderator).toEqual(expect.arrayContaining(["question:moderate", "participant:ban"]));
    expect(page).toMatch(/approve, reject or send questions back, pin .* leave a comment.*ban a participant/);
    expect(links(html)).toContain("/docs/moderation");
  });

  it("describes the AI inputs, includes the published measurement and keeps allowances private", () => {
    const page = text(markup(AiModerationPage));
    const questionState = { question: "Question", room: "Room", description: "Description" };
    expect(Object.keys(moderationRequest(questionState).state)).toEqual(Object.keys(questionState));
    const nameState = { name: "Example", room: "Private" };
    expect(nameModerationRequest(nameState).state).toEqual({ name: "Example" });
    const actions = source("src/app/actions.ts");
    const participantQuestions = source("src/lib/participant-questions.ts");
    expect(participantQuestions).toMatch(/\.classify\(\{\s*room: cleanVisibleText\(room\.name\),\s*description: moderationContext\(room\.description === null \? null : cleanVisibleText\(room\.description\)\),\s*question,\s*\}\)/);
    expect(participantQuestions).toContain("questionVerdict(resolved.room, parsed.data)");
    expect(actions).toContain('askParticipantQuestion({ kind: "visitor", offer }, code, text, requestId)');
    expect(actions).toContain("questionVerdict(resolved.room, question)");
    expect(actions).toContain(".classifyName({ name: parsed.data })");
    expect(wordCloudModerationRequest({ response: "Example", room: "Private", survey: "Prompt" } as never).state).toEqual({ response: "Example" });
    expect(actions).toContain(".classifyWordCloud({ response })");
    expect(page).toMatch(/model gets the question text, the room's name and up to 300 characters of its description\. No participant name, cookie or IP address/);
    expect(page).toMatch(/Anything held back stays available for human review.*Display names and new word-cloud answers are screened in every room.*receives only the name or the answer\. A refused name or answer is not saved, and a clearly offensive name also pauses naming for that person for 24 hours/);
    expect(page).toContain(normalise(AI_MODERATION_MEASUREMENT));
    expect(page).not.toMatch(/topicality|judges? (?:whether|if) .*on.topic|\b(?:1[,.]?000|10[,.]?000)\b|ai_questions_\d+/i);
  });

  it("matches the plan offer, visible surfaces and the saved Free choice", () => {
    const html = markup(CustomBrandingPage);
    const page = text(html);
    expect(FREE.branding).toBe(false);
    expect(PREMIUM.branding).toBe(true);
    expect(page).toContain(`${PREMIUM.planName} gives you ${PREMIUM_BRANDING_OFFER}`);
    expect(page).toMatch(/saving applies colours to your organization's open, upcoming and closed rooms.*room page, projector wall, and Zoom and Google Meet audience panels.*logo/);
    expect(page).toMatch(/Members get the colours on organization pages.*Administrators manage the palette.*upload, replace or remove/);
    expect(page).toMatch(new RegExp(`On ${FREE.planName}, you can preview the palettes, upload a logo and keep a choice for later.*When you upgrade.*rooms you open use the saved choice`));
    expect(source("src/lib/workspace-brand.ts")).toMatch(/if \(!entitlements.branding\) return null;/);
    for (const scheme of BRAND_SCHEMES) expect(page).toContain(BRAND_OPTIONS[scheme].name);
    expect(links(html)).toEqual(expect.arrayContaining(["/docs/branding", "/pricing"]));
  });

  it.each([
    ["/lean-coffee", LeanCoffeePage, leanCoffee],
    ["/polls", PollsPage, polls],
    ["/ai-moderation", AiModerationPage, moderation],
    ["/custom-branding", CustomBrandingPage, branding],
  ] as const)("gives %s a canonical entry and one visible page title", (path, render, metadata) => {
    expect(metadata.alternates?.canonical).toBe(path);
    expect(headings(markup(render)).filter(([level]) => level === 1)).toEqual([[1, metadata.title]]);
    expect(sitemap().filter(entry => new URL(entry.url).pathname === path)).toHaveLength(1);
  });
});
