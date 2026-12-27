import { describe, expect, it, vi } from "vitest";
import { createElement, type ReactNode } from "react";

vi.mock("@/components/screens/PublicLayout", () => ({ PublicLayout: ({ children }: { children: ReactNode }) => children }));
vi.mock("@clerk/nextjs", () => ({ PricingTable: () => null }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn() }) }));
import ZoomPage from "@/app/zoom/page";
import MeetPage from "@/app/google-meet/page";
import SlidesPage from "@/app/google-slides/page";
import ChatGptPage from "@/app/chatgpt/page";
import ClaudePage, { metadata as claudeMetadata } from "@/app/claude/page";
import McpPage from "@/app/mcp/page";
import { EmbedPresentButton } from "@/components/screens/EmbedSession";
import { Landing } from "@/components/screens/Landing";
import { ANONYMOUS_HOST_NO_ACCOUNT } from "@/lib/anonymous-host-copy";
import { SLIDES_COPY, SLIDES_FRESH_INSTALL_CAVEAT } from "@/lib/google-slides-copy";
import { API_TOKEN_SCOPES } from "@/lib/api-contract";
import { INTEGRATION_PAGES } from "@/lib/integration-pages";
import { SAMPLE_ROOM, sampleJoinUrl } from "@/lib/shot-samples";
import { FREE } from "@/lib/plan";
import { ZOOM_KEEP_ACTION, ZOOM_LIFETIME_SENTENCE } from "@/lib/zoom-policy";
import { bolded, links, markup, normalise, source, text } from "./support/docs";

describe("Works with claims", () => {
  it("links the Claude product page from the landing page's integrations section", () => {
    const landing = markup(() => createElement(Landing, { origin: "https://askone.test", initialSignedIn: false }));
    const integrations = landing.match(/AskOne in meetings, presentations and AI chats[\s\S]*?<\/section>/)?.[0] ?? "";
    expect(integrations).toMatch(/href="\/claude"[^>]*>Claude<\/a>/);
    expect(integrations).toMatch(/href="\/mcp"[^>]*>MCP and API<\/a>/);
  });

  it("uses the Free participant limit and anonymous lifetime for Zoom rooms", () => {
    const page = text(markup(ZoomPage));
    expect(page).toContain(ANONYMOUS_HOST_NO_ACCOUNT);
    expect(page).toContain(ZOOM_LIFETIME_SENTENCE);
    expect(page).toContain("Start one room at a time from Zoom");
    expect(page).toMatch(new RegExp(`organization can have up to ${FREE.activeRoomLimit} active rooms at a time on ${FREE.planName}`));
    expect(page).toContain(`up to ${FREE.participantCap.toLocaleString("en-US")} participants per room`);
    expect(page).toContain(ZOOM_KEEP_ACTION);
    expect(page).toMatch(/AI reviews .*questions/);
    expect(page).toMatch(/confirm the move to your AskOne organization/);
  });

  it("requires Google sign-in for Meet while preserving the no-AskOne-account claim", () => {
    const panel = normalise(source("src/components/screens/MeetStartPanel.tsx"));
    const signIn = panel.match(/Sign in with Google(?= to start a Q&A)/)?.[0];
    expect(signIn).toBeDefined();
    const page = text(markup(MeetPage));
    expect(page).toContain(signIn!);
    expect(page).toContain(ANONYMOUS_HOST_NO_ACCOUNT);
  });

  it("quotes the idle Meet host button that opens the wall", () => {
    const hostButton = text(markup(() => createElement(EmbedPresentButton, {
      code: "ABC234", vendor: "meet", origin: "https://askone.test",
    })));
    expect(bolded(markup(MeetPage))).toContain(hostButton.trim());
  });

  it("points Zoom hosts to the panel's copyable link and reserves the join QR for the wall", () => {
    const panel = source("src/components/screens/ZoomHostPanel.tsx");
    const label = panel.match(/<CopyAddress url=\{\`\$\{origin\}\/r\/\$\{room\.code\}\`\} label="([^"]+)"/)?.[1];
    expect(label).toBeDefined();
    expect(panel).toMatch(/<Marquee code=\{room\.code\}/);
    expect(source("src/components/screens/ProjectorScreen.tsx")).toContain("<Qr code={code}");
    const page = markup(ZoomPage);
    expect(bolded(page)).toContain(label);
    expect(text(page)).toMatch(/room code or copy the .* from the Zoom panel\. Present the live wall to show the join QR code/);
  });

  it("uses the Slides controls and their presentation caveat, with the shared Google workspace", () => {
    const page = markup(SlidesPage);
    expect(bolded(page)).toEqual([SLIDES_COPY.start, SLIDES_COPY.insert, SLIDES_COPY.admin, SLIDES_COPY.wall]);
    expect(text(page)).not.toContain(normalise(SLIDES_COPY.secondScreen));
    expect(text(page)).toContain("The Slides sidebar closes during the slideshow");
    expect(text(page)).toContain("same Google Workspace Marketplace add-on as Meet");
    expect(text(page)).toContain(normalise(SLIDES_FRESH_INSTALL_CAVEAT));
    expect(links(page)).toContain("/docs/slides");
    expect(text(page)).toMatch(/same Google account uses the same AskOne workspace in Slides and Meet/);
    expect(source("src/lib/zoom-host.ts")).toMatch(/hashZoomUser\(`\$\{MEET_UID_PREFIX\}\$\{subject\}`,/);
    expect(source("src/lib/google-slides-auth.ts")).toMatch(/const uid = `\$\{MEET_UID_PREFIX\}\$\{user.subject\}`;\s+return \{ userHash: hashZoomUser\(uid,/);
  });

  it("keeps the call-stage and join-slide content with the correct controls", () => {
    const zoom = markup(ZoomPage);
    const shared = zoom.match(/Meeting · shared wall[\s\S]*?<\/figure>/)?.[0];
    expect(shared).toBeDefined();
    expect(shared).toContain('class="shot__wall"');
    expect(shared).toContain('aria-label="QR code for ');
    expect(shared).not.toContain("<button");
    const meet = markup(MeetPage);
    expect(meet).toMatch(/class="shot__integration-layout"[\s\S]*Main stage[\s\S]*class="shot__wall"[\s\S]*Waiting for you[\s\S]*<\/figure>/);
    const slides = markup(SlidesPage);
    expect(slides).toMatch(/class="shot__integration-layout shot__integration-layout--slides"[\s\S]*class="shot__join-slide" data-theme="light"/);
    for (const value of [SLIDES_COPY.joinTitle, SLIDES_COPY.joinHint, SLIDES_COPY.update, SAMPLE_ROOM.code]) {
      expect(text(slides)).toContain(value);
    }
    const host = slides.match(/Browser tab · host[\s\S]*?<\/figure>/)?.[0];
    expect(host).toBeDefined();
    expect([...host!.matchAll(/<button\b[^>]*>([^<]+)<\/button>/g)].map(([, label]) => label)).toEqual(["Approve", "Hide"]);
  });

  it("describes the ChatGPT plugin's anonymous room, poll and host handoff", () => {
    const plugin = source("src/lib/chatgpt-plugin.ts");
    for (const tool of ["create_qa_room", "create_survey", "get_host_link", "get_results"]) {
      expect(plugin).toContain(`name: "${tool}"`);
    }
    expect(plugin).toContain("startAnonymousRoom(userHash, uid,");
    const page = text(markup(ChatGptPage));
    expect(page).toContain(ANONYMOUS_HOST_NO_ACCOUNT);
    expect(page).toContain(ZOOM_LIFETIME_SENTENCE);
    expect(page).toMatch(/keep your rooms, open the host controls in a browser/);
    expect(page).toMatch(/open an audience Q&A room or run a live poll/);
  });

  it("describes the Claude plugin's AskOne sign-in and hosting workflow", () => {
    const html = markup(ClaudePage);
    const page = text(html);
    expect(claudeMetadata.alternates?.canonical).toBe(INTEGRATION_PAGES.claude.href);
    expect(links(html)).toContain(INTEGRATION_PAGES.claude.guide);
    expect(page).toMatch(/sign in with your AskOne account.*organization you administer/);
    expect(page).toContain("Anyone with an account can ask and read their own questions.");
    expect(page).toContain("first authorized host tool call");
    expect(page).toContain("Your question appears without a name.");
    expect(page).toContain("The room's hosts and moderators never see your account or email.");
    expect(page).toMatch(/hosted MCP server and includes the askone skill/);
    expect(page).toMatch(/prepare a room and draft your polls.*launch each poll.*approve or hide waiting questions.*mark questions answered/);
    expect(page).toMatch(/close the room, draft a FAQ from the approved and answered questions.*report with the poll results/);
    expect(page).toMatch(/Your audience asks questions, upvotes and answers polls in their browser without an account/);
    expect(page).not.toContain(ANONYMOUS_HOST_NO_ACCOUNT);
    expect(page).not.toContain(ZOOM_LIFETIME_SENTENCE);
  });

  it("describes organization admin host tools and signed-in participant tools", () => {
    const auth = source("src/lib/mcp-auth.ts");
    expect(auth).toContain("principal: await requireApiToken(request, seen)");
    expect(auth).toContain('"organization_required"');
    expect(auth).toContain('"admin_required"');
    const server = source("src/lib/mcp-server.ts");
    const tools = [...server.matchAll(/\{ name: "(\w+)", description:/g)].map(([, name]) => name);
    expect(tools).toEqual(expect.arrayContaining([
      "create_room", "create_survey", "moderate_question", "close_room", "get_room_qa", "get_survey_results",
    ]));
    expect(tools.some(name => /ask|vote/.test(name))).toBe(false);
    expect(auth).toContain('"organization_not_found"');
    const html = markup(McpPage);
    const page = text(html);
    expect(page).toMatch(/first authorized host tool call/);
    expect(page).toContain("Add the server to your MCP client, then sign in with your AskOne account.");
    expect(page).toContain("Anyone with an account can ask and read their own questions.");
    expect(page).toContain("For host tools, select an organization you administer.");
    expect(page).toContain("With an organization admin signed in through OAuth or a new organization API token");
    expect(page).toContain("Your question appears without a name.");
    expect(page).toContain("The room's hosts and moderators never see your account or email.");
    expect(page).not.toContain("asking questions and voting stay with the audience");
    expect(page).toMatch(/ask.*own questions/i);
    expect(links(html)).toEqual(expect.arrayContaining(["/chatgpt", "/claude"]));
    expect(links(html)).not.toContain("/rooms");
  });

  it("describes the token-only REST endpoints and their read and write scopes on the agent page", () => {
    const html = markup(McpPage);
    const page = text(html);
    const [read, write] = API_TOKEN_SCOPES;
    expect(source("src/app/api/v1/rooms/route.ts")).toMatch(/GET[\s\S]*requireApiToken\(request, log\.seen\)[\s\S]*POST[\s\S]*apiWriteRequest\(request, log\.seen\)/);
    expect(source("src/lib/api-tokens.ts")).toMatch(/scopes.includes\("rooms:write"\)[\s\S]*scopes.includes\("rooms:read"\)/);
    expect(page).toMatch(/REST API accepts organization API tokens only\. OAuth is available through MCP/);
    expect(page).toContain(`GET requests require ${read} . POST requests also require ${write} .`);
    expect(page).toMatch(/manage rooms and surveys, moderate questions, and read Q&A and survey results/);
    expect(page).toContain("Claude");
    expect(links(html)).toContain("/docs/mcp");
  });

  it("shows a real create-room result shape in each agent transcript with the same room in its paired shot", () => {
    const join = sampleJoinUrl(SAMPLE_ROOM.code);
    const plugin = source("src/lib/chatgpt-plugin.ts");
    const host = source("src/lib/host-api.ts");
    expect(plugin).toMatch(/status: "created", code: room.code, name, \.\.\.links\(room.code, ticket\)/);
    expect(host).toMatch(/join_url: new URL.*projector_url: new URL/s);
    for (const [component, badge] of [[ChatGptPage, false], [ClaudePage, true], [McpPage, true]] as const) {
      const html = markup(component);
      const transcript = text(html.slice(html.indexOf('class="shot__transcript"'), html.indexOf('<figcaption')));
      expect(transcript).toMatch(/You.*Assistant/);
      expect(transcript.includes("create_room")).toBe(badge);
      for (const detail of [SAMPLE_ROOM.name, SAMPLE_ROOM.code, join, `${join}/projector`]) expect(transcript).toContain(detail);
      expect(links(html)).not.toContain(join);
    }
  });

  it.each([ZoomPage, MeetPage, SlidesPage, ChatGptPage, ClaudePage, McpPage])("keeps off-site buttons in a separate tab and the guide in place ($name)", page => {
    const html = markup(page);
    const buttons = html.match(/<div class="lander__cta">([\s\S]*?)<\/div>/)?.[1];
    expect(buttons).toBeDefined();
    const anchors = [...buttons!.matchAll(/<a\b[^>]*>/g)].map(([anchor]) => anchor);
    expect(anchors.length).toBeGreaterThan(0);
    for (const anchor of anchors) {
      if (anchor.includes('href="/')) {
        expect(anchor).not.toContain("target=");
      } else {
        expect(anchor).toContain('target="_blank"');
        expect(anchor).toContain('rel="noopener noreferrer"');
      }
    }
  });
});
