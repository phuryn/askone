import { existsSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/* The page builds its addresses from `APP_URL` when it is imported, and the
   examples below are production's, so it is set before any import. */
vi.hoisted(() => { process.env.APP_URL = "https://askone.org/"; });

import McpPage from "@/app/docs/mcp/page";
import { MAX_QUESTION_ANSWER } from "@/lib/limits";
import { bolded, links, markup, normalise, source, text } from "./support/docs";

/* `/docs/mcp`. The tool list is the claim most likely to drift, so it is held
 * to the tools `src/lib/mcp-server.ts` actually declares, in both directions,
 * and each tool sits in the group its own description puts it in. The page
 * describes both ways in: signing in (OAuth, L10) and an API token. */

const html = markup(McpPage);
const guide = text(html);
const SERVER = source("src/lib/mcp-server.ts");
const API_TOKENS = source("src/components/screens/ApiTokens.tsx");
const PACKAGE_VERSION = (JSON.parse(source("packages/askone-mcp/package.json")) as { version: string }).version;
// The public export ships these two at the root and in the package (open-source/manifest.json).
const READMES = existsSync("open-source/README.md")
  ? [source("open-source/README.md"), source("open-source/packages/askone-mcp/README.md")]
  : [source("README.md"), source("packages/askone-mcp/README.md")];

/** `{ name: "list_rooms", description: "…" … }` → [name, description]. */
const declared = [...SERVER.matchAll(/\{ name: "(\w+)", description: "((?:[^"\\]|\\.)*)"/g)].map(match => [match[1], match[2]] as const);
const participants = [...source("src/lib/mcp-participant-tools.ts").matchAll(/name: "(\w+)", access: "participant"/g)].map(match => match[1]);
const section = (from: string, to: string) => html.slice(html.indexOf(from), html.indexOf(to));
const toolsIn = (fragment: string) => [...fragment.matchAll(/<li><code>(\w+)<\/code>/g)].map(match => match[1]);

describe("the MCP guide lists exactly the tools the server declares", () => {
  it("names every declared tool once, and nothing else", () => {
    expect(declared.length).toBeGreaterThanOrEqual(10); // the regex found the real list
    const listed = toolsIn(section("<h3>Reading, with any token</h3>", "<h2>What it cannot do</h2>"));
    expect([...listed].sort()).toEqual([...declared.map(([name]) => name), ...participants].sort());
    expect(new Set(listed).size).toBe(listed.length);
  });

  it("puts each tool in the group its description puts it in", () => {
    const reading = toolsIn(section("<h3>Reading, with any token</h3>", "<h3>Host actions, with a token that can change rooms</h3>"));
    const writing = toolsIn(section("<h3>Host actions, with a token that can change rooms</h3>", "<h3>Participant tools, with an AskOne account</h3>"));
    const attending = toolsIn(section("<h3>Participant tools, with an AskOne account</h3>", "<h2>What it cannot do</h2>"));
    expect(attending).toEqual(participants);
    expect(participants).toEqual(["ask_question", "get_my_questions"]);
    for (const [name, description] of declared) {
      const needsWrite = /rooms:write/.test(description);
      expect(needsWrite ? writing : reading, name).toContain(name);
    }
  });

  it("host tools cannot ask, vote or delete, and signed-in people can ask and read their own questions", () => {
    for (const [name] of declared) expect(name).not.toMatch(/ask|vote|delete|ban|pin/);
    expect(SERVER).toContain("Participant tools require a signed-in person.");
    expect(guide).toContain("ask_question");
    expect(guide).toContain("get_my_questions");
    expect(guide).toContain("These tools require signing in through OAuth.");
    expect(guide).toContain("Your question appears without a name.");
    expect(guide).toContain("The room's hosts and moderators never see your account or email.");
    expect(guide).toContain("An agent cannot vote or answer surveys.");
    expect(guide).not.toContain("An agent cannot ask questions");
    expect(guide).toContain("It cannot delete anything.");
  });

  it("repeats the descriptions' defaults and limits", () => {
    const description = (name: string) => declared.find(([tool]) => tool === name)![1];
    expect(description("create_survey")).toContain("Results are shown to the audience by default; show_results=false keeps them private.");
    expect(guide).toContain("Results are shown to the audience by default; show_results=false keeps them private.");
    expect(description("answer_question")).toContain("up to 1,000 characters");
    expect(guide).toContain(`up to ${MAX_QUESTION_ANSWER.toLocaleString("en-US")} characters`);
    expect(description("moderate_question")).toContain("a question a person hid cannot be restored");
    expect(guide).toContain("a question a person hid cannot be restored");
  });
});

describe("the MCP guide's connection details", () => {
  it("names the hosted endpoint this app serves, with bearer authentication", () => {
    expect(guide).toContain("https://askone.org/api/mcp");
    expect(existsSync("src/app/api/mcp/route.ts")).toBe(true);
    expect(guide).toContain("Authorization: Bearer <token>");
    expect(guide).toContain("Streamable HTTP");
  });

  it("describes signing in with what the server actually enforces", () => {
    // L10. Each promise on the page is a refusal or a route in the tree.
    expect(guide).toContain("signing in (OAuth)");
    expect(existsSync("src/app/.well-known/oauth-protected-resource/api/mcp/route.ts")).toBe(true);
    const AUTH = source("src/lib/mcp-auth.ts");
    expect(AUTH).toContain('"admin_required"');
    expect(guide).toContain("To host, choose an organization you administer.");
    expect(guide).toContain("Anyone with an AskOne account can use the participant tools.");
    expect(AUTH).toContain('adapters.workspace(member, "mcp_oauth")');
    expect(guide).toMatch(/first authorized host tool call/);
    expect(guide).toMatch(/moderator.*host tools/i);
    // The local package takes a token only.
    expect(guide).toContain("the open-source server you run on your own machine uses a token");
  });

  it("gives the local package, its Node floor, its variable and the Desktop bundle", () => {
    expect(guide).toContain("npx -y askone-mcp");
    expect(guide).toContain("Node.js 20.3 or later");
    expect(guide).toContain("ASKONE_API_TOKEN");
    expect(guide).toContain("askone.mcpb");
    // The bundle is on the package's own release; app releases are Latest and carry none (round 15).
    const bundle = `https://github.com/phuryn/askone/releases/tag/v${PACKAGE_VERSION}`;
    expect(links(html)).toContain(bundle);
    expect(links(html).some(link => link.includes("/releases/latest"))).toBe(false);
    for (const readme of READMES) {
      expect(readme).toContain(`(${bundle})`);
      expect(readme).not.toContain("/releases/latest");
    }
    expect(links(html)).toContain("https://github.com/phuryn/askone");
    expect(guide).toContain("io.github.phuryn/askone");
  });

  it("keeps the code blocks as code: commands and a parseable JSON configuration", () => {
    const blocks = [...html.matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)].map(match => normalise(match[1].replace(/<[^>]*>/g, "")));
    expect(blocks.some(block => block.startsWith("claude mcp add --transport http askone https://askone.org/api/mcp"))).toBe(true);
    expect(blocks).toContain("claude mcp add --transport http askone https://askone.org/api/mcp");
    expect(blocks).toContain("claude mcp add --scope project askone -e 'ASKONE_API_TOKEN=${ASKONE_API_TOKEN}' -- npx -y askone-mcp");
    expect(blocks).toContain("claude mcp add --transport http askone https://askone.org/api/mcp \\ --scope project --header 'Authorization: Bearer ${ASKONE_API_TOKEN}'");
    // The shell must never expand the token into a client's arguments.
    expect(blocks.filter(block => block.startsWith("claude mcp add")).some(block => block.includes("$ASKONE_API_TOKEN"))).toBe(false);
    const json = [...html.matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)].map(match => match[1])
      .find(block => block.trim().startsWith("{"))!;
    const config = JSON.parse(json.replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
    expect(config.mcpServers.askone).toEqual({ command: "npx", args: ["-y", "askone-mcp"], env: { ASKONE_API_TOKEN: "your-token" } });
  });

  it("names the token controls the product renders", () => {
    for (const quoted of ["API tokens", "Token name", "Create token", "Copy token", "Revoke", "Read-only", "Can read and change rooms"]) {
      expect(guide).toContain(quoted);
      expect(normalise(API_TOKENS)).toContain(quoted);
    }
    expect(source("src/components/screens/WorkspaceOrganizationSwitcher.tsx")).toContain('label="API tokens"');
    expect(API_TOKENS).toContain("This is the only time this token is shown");
    expect(guide).toContain("The token is shown only once.");
    // "Manage" is Clerk's, from its CDN, so it is not in this tree to pin.
    const pinned = new Set(["Manage", "API tokens", "Token name", "Create token", "Copy token", "Revoke", "Read-only", "Can read and change rooms"]);
    expect(bolded(html).filter(phrase => !pinned.has(phrase))).toEqual([]);
  });

  it("states the shared token rate limit the API enforces", () => {
    expect(source("src/lib/api-tokens.ts")).toContain('rateLimit(data.workspace_id, data.id, "host-api", 60)');
    expect(guide).toContain("60 per token per minute");
  });
});

describe("the MCP guide on another deployment", () => {
  it("documents that deployment's own server, not production's", async () => {
    vi.resetModules();
    vi.stubEnv("APP_URL", "https://preview.example.test");
    try {
      const { default: DevPage } = await import("@/app/docs/mcp/page");
      const dev = text(markup(DevPage));
      expect(dev).toContain("claude mcp add --transport http askone https://preview.example.test/api/mcp");
      expect(dev).toContain("The base URL is https://preview.example.test/api/v1");
      expect(dev).not.toContain("https://askone.org/api");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
