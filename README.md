# AskOne

AskOne runs live Q&A for talks, webinars and classes. Open a room and share its link or QR code. People can ask questions and vote from their phones without an account. Hosts and moderators can approve, hide, pin and mark questions answered. The projector view shows the top questions as votes come in. You can run polls alongside the Q&A.

Use the hosted service at [askone.org](https://askone.org), or follow the [self-hosting guide](docs/self-hosting.md) to run the app with your own Supabase, Clerk and OpenRouter accounts.

## MCP server

Use the hosted MCP server over HTTP, or run the `askone-mcp` package locally over stdio. The package calls AskOne's host API.

## Connect

To connect an agent to the hosted service, add `https://askone.org/api/mcp` to your MCP client. Sign in as an organization admin and select your workspace, or use an organization API token as a bearer credential.

For a local stdio server, run `npx -y askone-mcp` with `ASKONE_API_TOKEN` in the environment. The [MCP setup guide](packages/askone-mcp/README.md#connect) has client configurations, the Claude Desktop bundle, and the `ASKONE_URL` setting for a self-hosted copy.

## Tools

An agent can prepare, open and close rooms, run polls, moderate waiting questions, mark questions answered and read the results. Asking and voting are audience actions. See the [tool reference](packages/askone-mcp/README.md#tools) for arguments and token requirements.

## Agent skill and Claude Code plugin

The [AskOne skill](plugins/askone/skills/askone/SKILL.md) walks an agent through hosting a session. The Claude Code plugin includes the skill and connects to the hosted MCP server. See the [installation instructions](packages/askone-mcp/README.md#agent-skill-and-claude-code-plugin).

## License and trademarks

The AskOne app is licensed under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`). The [notice](NOTICE) contains an additional permission for Google's Meet add-ons SDK.

The [`askone-mcp` package](packages/askone-mcp/LICENSE) and the [Claude Code plugin](plugins/askone/LICENSE) keep their MIT licenses. The AskOne name and logo have separate [trademark and brand terms](TRADEMARK.md).

## Issues and support

This is AskOne's public issue tracker and a reviewed, one-way copy of the app source. Code comments sometimes cite internal design documents, such as `AGENTS.md` or `prompts/007`, which are not published; the code and its tests are the reference here. See [Contributing](CONTRIBUTING.md) to report a bug, suggest a feature or ask about self-hosting. For private matters about the hosted service, use [AskOne support](https://askone.org/support). Send vulnerability reports through the channel in [SECURITY.md](SECURITY.md).

## Links

- [AskOne MCP on Glama](https://glama.ai/mcp/servers/phuryn/askone)
- [GitHub releases and Claude Desktop bundles](https://github.com/phuryn/askone/releases/latest)
