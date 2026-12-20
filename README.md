# AskOne

AskOne runs live Q&A for talks, webinars and classes. Open a room and share its link or QR code. People can ask questions and vote from their phones without an account. Hosts and moderators can approve, hide, pin and mark questions answered. The projector view shows the top questions as votes come in. You can run polls alongside the Q&A.

Use the hosted service at [askone.org](https://askone.org), or follow the [self-hosting guide](docs/self-hosting.md) to run the app with your own Supabase, Clerk and OpenRouter accounts.

## MCP server

Use the hosted MCP server over HTTP, or run the `askone-mcp` package locally over stdio. The package calls AskOne's host API.

## Connect

To connect an agent to the hosted service, add `https://askone.org/api/mcp` to your MCP client. Anyone with an AskOne account can connect to ask the speaker and read their own questions in a room using its code or link. For host tools, sign in and select an organization you administer, or use an organization API token as a bearer credential. AskOne creates the organization's workspace on the first authorized host tool call.

For a local stdio server, run `npx -y askone-mcp` with `ASKONE_API_TOKEN` in the environment. The [MCP setup guide](packages/askone-mcp/README.md#connect) has client configurations, the Claude Desktop bundle, and the `ASKONE_URL` setting for a self-hosted copy.

## Tools

An agent can prepare, open and close rooms, run polls, moderate waiting questions, mark questions answered and read the results. Signed-in participants can use the hosted `ask_question` and `get_my_questions` tools. Their questions appear without a name; hosts and moderators never see their account or email. Voting and answering polls happen in the audience room. See the [host tool reference](packages/askone-mcp/README.md#tools) for arguments and token requirements.

## Agent skill and Claude Code plugin

The [AskOne skill](plugins/askone/skills/askone/SKILL.md) walks an agent through hosting or attending a session. The Claude Code plugin includes the skill and connects to the hosted MCP server. See the [installation instructions](packages/askone-mcp/README.md#agent-skill-and-claude-code-plugin).

## How it's built

AskOne is built and released by AI coding agents that follow [product-engineering](https://github.com/phuryn/product-engineering), an MIT-licensed collection of agent skills. The skills set how screens are designed, who may do what, how Supabase and Clerk run in production, and what every release passes: the full test suite and a fresh independent review. Code comments that name a skill, such as `saas-authorization`, refer to that collection.

To work on this code the same way, open your agent in this folder and ask:

```
Please install skills from phuryn/product-engineering on GitHub in this project only. Enable auto updates.
```

The collection's [install instructions](https://github.com/phuryn/product-engineering#install) give the commands for Claude Code, Codex and other agents.

## License and trademarks

The AskOne app is licensed under the [GNU Affero General Public License, version 3 only](LICENSE) (`AGPL-3.0-only`). The [notice](NOTICE) contains an additional permission for Google's Meet add-ons SDK.

The [`askone-mcp` package](packages/askone-mcp/LICENSE) and the [Claude Code plugin](plugins/askone/LICENSE) keep their MIT licenses. The AskOne name and logo have separate [trademark and brand terms](TRADEMARK.md).

## Issues and support

This is AskOne's public issue tracker and a reviewed, one-way copy of the app source. Code comments sometimes cite internal design documents, such as `AGENTS.md` or `prompts/007`, which are not published; the code and its tests are the reference here. See [Contributing](CONTRIBUTING.md) to report a bug, suggest a feature or ask about self-hosting. For private matters about the hosted service, use [AskOne support](https://askone.org/support). Send vulnerability reports through the channel in [SECURITY.md](SECURITY.md).

## Links

- [AskOne MCP on Glama](https://glama.ai/mcp/servers/phuryn/askone)
- [Releases](https://github.com/phuryn/askone/releases): one per production release, and the `askone-mcp` package's own; the Claude Desktop bundle is on [askone-mcp v1.2.3](https://github.com/phuryn/askone/releases/tag/v1.2.3)
