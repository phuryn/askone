/** Where a host installs AskOne: the meeting apps, the ChatGPT and Claude
 *  plugins, and the standalone Claude connector (`docs/distribution.md`). One object, because
 *  askone.org links them from several places — Works with, the docs index and
 *  each integration's guide — and `tests/unit/marketplace-links.test.ts` pins
 *  the exact addresses, so a listing that moves fails a test instead of leaving
 *  dead links. The vendors' plain links: no badge image is used, so no CSP
 *  source is added for one. */
export const MARKETPLACE_LISTINGS = {
  zoom: {
    marketplace: "Zoom App Marketplace",
    url: "https://marketplace.zoom.us/apps/TOnSQOElR1GxRR5EBNrOOw",
  },
  meet: {
    marketplace: "Google Workspace Marketplace",
    url: "https://workspace.google.com/marketplace/app/askone/442217458175",
  },
  /** A published plugin is found by this direct link or by searching its exact
   *  name; OpenAI chooses what its directory's main pages feature. The id is
   *  the plugin's in the developer portal (`docs/distribution.md`). */
  chatgpt: {
    marketplace: "ChatGPT plugin directory",
    url: "https://chatgpt.com/plugins/plugin_asdk_app_6adb84711a4081919a0fdcb8bc84a4a8",
  },
  /** Published `2026-12-13` (owner). The repository manifest documents the
   *  plugin; the directory's response to scripts is 403. */
  claudePlugin: {
    marketplace: "Claude's plugin directory",
    url: "https://claude.ai/plugins/id/plugin_01NaMm3EbqvcEsMat9g2nvDk",
  },
  /** The hosted MCP server's listing, published `2026-12-10` (owner). Its slug
   *  is permanent and keeps "pools" from the listing's first name; the name
   *  "AskOne: Live Q&A and Polls" awaits Anthropic's review (`2026-12-10`). claude.ai answers 403 to scripts, so only a
   *  browser can confirm the page. */
  claude: {
    marketplace: "Claude connectors directory",
    url: "https://claude.ai/directory/connectors/ask-one-live-q-a-and-pools",
  },
} as const;

/** Glama lists the open-source server and the hosted connector separately
 *  (docs/distribution.md). The MCP guide links the server and /mcp links the
 *  connector. The listing tests pin the exact vendor addresses. */
export const GLAMA_MCP_LISTING = { directory: "Glama", url: "https://glama.ai/mcp/servers/phuryn/askone" } as const;
export const GLAMA_MCP_CONNECTOR = "https://glama.ai/mcp/connectors/io.github.phuryn/askone";

export const MCP_DIRECTORY_LISTINGS = [
  GLAMA_MCP_LISTING,
  { directory: "mcp.so", url: "https://mcp.so/servers/askone-live-q-a-and-polls" },
] as const;
