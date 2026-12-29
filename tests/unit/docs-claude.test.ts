import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import ClaudeDocsPage from "@/app/docs/claude/page";
import McpDocsPage from "@/app/docs/mcp/page";
import { MAX_SURVEYS_PER_SESSION } from "@/lib/limits";
import { links, markup, source, text } from "./support/docs";

const html = markup(ClaudeDocsPage);
const guide = text(html);
// The public export moves the plugin and the package README to their published paths.
const published = existsSync("open-source/plugins/askone") ? "open-source/" : "";
const plugin = `${published}plugins/askone`;
const manifest = JSON.parse(source(`${plugin}/.claude-plugin/plugin.json`));
const skill = source(`${plugin}/skills/askone/SKILL.md`);
const readme = source(`${published}packages/askone-mcp/README.md`);

describe("the Claude plugin guide", () => {
  it("describes the packaged skill and the organization's hosted MCP connection", () => {
    expect(manifest.mcpServers).toEqual({ askone: { type: "http", url: "https://askone.org/api/mcp" } });
    expect(skill).toMatch(/^---\s+name: askone\s/);
    expect(guide).toMatch(/bundles the hosted MCP server with the askone skill/);
    expect(guide).toMatch(/Sign in with your AskOne account.*To host, choose an organization you currently administer/);
    expect(guide).toContain("Anyone with an AskOne account can use the participant tools.");
    expect(guide).toContain("Your host tools can read and change rooms in the organization you chose while you are an administrator.");
    expect(links(html)).not.toContain("/rooms");
    expect(guide).toContain("AskOne sets up its workspace on your first authorized host tool call.");
    // The first authorized host tool sets up the workspace (creation_origin 'mcp_oauth').
    expect(skill).toContain("The workspace is ready on the first authorized host tool call");
    expect(skill).not.toMatch(/dashboard/i);
    const auth = source("src/lib/mcp-auth.ts");
    expect(auth).toContain('PERMISSIONS_BY_ROLE[role].includes("token:manage")');
    expect(auth).toContain('"organization_not_found"');
    expect(auth).toContain('"admin_required"');
    expect(guide).toContain("Rooms follow your AskOne organization's plan.");
    expect(source("src/lib/mcp-server.ts")).toContain("Rooms follow the organization's plan and branding");
  });

  it("states the plan limit as active rooms, as the tools and REST do (L67)", () => {
    expect(skill).toContain("A room is active when it is open or set to open by itself.");
    expect(skill).toContain("Free allows 3 active rooms at a time");
    expect(source("src/lib/mcp-server.ts")).toContain("A room is active when it is open or set to open by itself.");
    expect(skill).not.toMatch(/\bopen rooms? at a time\b|rooms open at a time/);
    expect(source(`${published}docs/self-hosting.md`)).toContain("three active rooms at a time");
  });

  it("counts drafts with current launches and keeps the same room for the next session", () => {
    expect(skill).toContain(`${MAX_SURVEYS_PER_SESSION} surveys per session`);
    expect(skill).toContain("Drafts and surveys launched in this session count together.");
    expect(skill).toMatch(/survey_limit_reached.*next session/);
  });

  it("documents the hosted OAuth attendee tools in the plugin", () => {
    expect(manifest.version).toBe("1.1.1");
    for (const name of ["ask_question", "get_my_questions"]) expect(skill).toContain(`\`${name}\``);
    expect(skill).toContain("askone.org/r/K7Q2MX` gives `K7Q2MX");
    expect(skill).toContain("Both participant tools need OAuth");
    expect(skill).toContain("A moderator or non-member receives `admin_required` on host tools");
    expect(skill).toContain("The question appears without a name.");
    expect(skill).toContain("`join_url`");
    expect(guide).toContain("Your question appears without a name.");
    expect(guide).toContain("The room's hosts and moderators never see your account or email.");
    expect(guide).toMatch(/room code.*room link/);
    expect(guide).toContain("read your own visible questions");
  });

  it("publishes the package's modern and legacy install steps in one guide", () => {
    const commands = [...html.matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)].map(([, code]) => code);
    expect(commands).toEqual([
      "/plugin install askone --marketplace phuryn/askone",
      "/plugin marketplace add phuryn/askone",
      "/plugin install askone@askone",
      "npx skills add phuryn/askone",
    ]);
    const mcpGuide = markup(McpDocsPage);
    for (const command of commands) {
      expect(readme).toContain(`\`${command}\``);
      expect(mcpGuide).not.toContain(command);
    }
    const minimum = readme.match(/Claude Code (\d+\.\d+\.\d+) or later/)?.[1];
    expect(minimum).toBeDefined();
    expect(guide).toContain(`Claude Code ${minimum} or later`);
    expect(guide).toMatch(/Then run \/mcp , choose askone and sign in/);
    expect(links(mcpGuide)).toContain("/docs/claude");
  });

  it("keeps prep, live hosting and recap on the host tools and participation with the audience", () => {
    const server = source("src/lib/mcp-server.ts");
    const tools = [...server.matchAll(/\{ name: "(\w+)", description:/g)].map(([, name]) => name);
    for (const tool of ["create_room", "create_survey", "open_room", "moderate_question", "answer_question", "close_room", "get_room_qa", "get_survey_results"]) {
      expect(tools).toContain(tool);
      expect(skill).toContain(`\`${tool}\``);
    }
    expect(tools.some(name => /ask|vote|submit/.test(name))).toBe(false);
    expect(guide).toMatch(/prepare a Q&A room and save your polls as drafts.*open the room.*launch each poll.*this session's waiting questions.*approve or hide.*mark questions answered/);
    expect(guide).toMatch(/Your audience uses the join link to ask, upvote and answer polls/);
    expect(skill).toContain("The FAQ takes approved and answered questions only");
    expect(guide).toMatch(/close the room.*draft a FAQ from the approved and answered questions and write a short report with aggregate poll results/);
  });
});
