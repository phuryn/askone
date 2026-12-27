import type { Metadata } from "next";
import Link from "next/link";
import { DocsGuide, DocsSection } from "@/components/DocsGuide";
import { GuideCodeBlock } from "@/components/guide/GuideCodeBlock";
import { ProductShot } from "@/components/screens/ProductShot";
import { docsEntry, docsTitle } from "@/lib/docs";
import { INTEGRATION_PAGES } from "@/lib/integration-pages";
import { MARKETPLACE_LISTINGS } from "@/lib/marketplace";

const integration = INTEGRATION_PAGES.claude;
const GUIDE = docsEntry(integration.guide);
const sections = {
  add: { id: "add", title: "Add the plugin in Claude Desktop" },
  code: { id: "claude-code", title: "Install in Claude Code" },
  run: { id: "run", title: "Prepare and run your session" },
  recap: { id: "recap", title: "Close the room and write a recap" },
  attend: { id: "attend", title: "Ask and read your own questions" },
  alternatives: { id: "alternatives", title: "Use the connector or install the skill separately" },
} as const;

export const metadata: Metadata = {
  title: docsTitle(GUIDE),
  alternates: { canonical: GUIDE.href },
  description: GUIDE.summary,
};

export default function ClaudeDocsPage() {
  return (
    <DocsGuide
      entry={GUIDE}
      updated="26 December 2026"
      details={{
        facts: {
          who: "Anyone with an AskOne account. Host tools require an organization administrator.",
          plan: "Rooms follow your AskOne organization’s plan.",
          audience: "A browser with cookies enabled to participate. No account needed.",
        },
        contents: Object.values(sections),
        product: { href: integration.href, title: GUIDE.title },
      }}
      intro={<p>The AskOne plugin bundles the hosted MCP server with the <code>askone</code> skill. The server
        gives Claude the host controls and room results, and lets signed-in participants ask and read their own questions.
        The skill guides Claude through your session, from drafting polls to writing a FAQ and a report.</p>}
      lead={<ProductShot scene="phone" caption="Example audience room. Participants use the join link to ask questions, upvote and answer polls." />}
    >
      <DocsSection {...sections.add}>
        <ol>
          <li>Open <a href={MARKETPLACE_LISTINGS.claudePlugin.url}>AskOne in {MARKETPLACE_LISTINGS.claudePlugin.marketplace}</a> and add it in Claude Desktop.</li>
          <li>If you’re new to AskOne, sign up when Claude asks you to sign in.</li>
          <li>Sign in with your AskOne account when Claude connects. To host, choose an organization you currently administer.
            Allow access.</li>
        </ol>
        <p>Anyone with an AskOne account can use the participant tools. Your host tools can read and change
          rooms in the organization you chose while you are an administrator. AskOne sets up its workspace on your first authorized host tool call.</p>
      </DocsSection>

      <DocsSection {...sections.code}>
        <p>In Claude Code 2.1.275 or later, run</p>
        <GuideCodeBlock code="/plugin install askone --marketplace phuryn/askone" />
        <p>On older versions, run these two commands in order.</p>
        <GuideCodeBlock code="/plugin marketplace add phuryn/askone" />
        <GuideCodeBlock code="/plugin install askone@askone" />
        <p>Then run <code>/mcp</code>, choose <code>askone</code> and sign in with your AskOne account.
          The same host and participant access rules apply.</p>
      </DocsSection>

      <DocsSection {...sections.run}>
        <ol>
          <li>Ask Claude to prepare a Q&amp;A room and save your polls as drafts. Use the audience link for the invite and
            the projector link for the big screen.</li>
          <li>Ask Claude to open the room when you’re ready. Your audience uses the join link to ask, upvote and answer polls.</li>
          <li>Ask Claude to launch each poll when its topic comes up. Review this session’s waiting questions and tell Claude which to approve or hide.
            Ask it to mark questions answered as you go. Claude can read earlier sessions but can only change questions in the current one.</li>
        </ol>
        <p>For example, try &ldquo;Prepare a Q&amp;A room for Friday’s workshop and draft a poll asking whether we should cover planning or delivery first.&rdquo;</p>
      </DocsSection>

      <DocsSection {...sections.recap}>
        <p>Ask Claude to close the room. This closes its live polls and ends audience participation. Then ask Claude to draft
          a FAQ from the approved and answered questions and write a short report with aggregate poll results and open questions.</p>
      </DocsSection>

      <DocsSection {...sections.attend}>
        <p>As a participant, give Claude the room code (the six characters after <code>/r/</code>) or the room link.
          For example, try &ldquo;Send my question to the speaker in room K7Q2MX: where can I find the slides?&rdquo;
          Claude can report whether the question is live, waiting for the host, or not accepted.</p>
        <p>Ask Claude what happened to your questions in that room to read your own visible questions, their votes,
          status and host comments. Claude cannot read private email replies. Use the same AskOne account
          you used to ask. Questions you asked in a browser or through ChatGPT are separate. Your question appears without a name.
          The room&rsquo;s hosts and moderators never see your account or email.</p>
      </DocsSection>

      <DocsSection {...sections.alternatives}>
        <p>To use the hosted server on its own, add AskOne from the{" "}
          <a href={MARKETPLACE_LISTINGS.claude.url}>{MARKETPLACE_LISTINGS.claude.marketplace}</a> and sign in with your
          AskOne account. See the <Link href={INTEGRATION_PAGES.mcp.guide}>MCP and API guide</Link> for direct server setup and the full tool list.</p>
        <p>To install the <code>askone</code> skill in another agent, run</p>
        <GuideCodeBlock code="npx skills add phuryn/askone" />
      </DocsSection>
    </DocsGuide>
  );
}
