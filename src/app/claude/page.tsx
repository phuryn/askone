import { PairedShots, ReadingText } from "@/components/kit/Reading";
import { ProductShot } from "@/components/screens/ProductShot";
import { WorksWithPage } from "@/components/screens/WorksWithPage";
import { INTEGRATION_PAGES, integrationMetadata } from "@/lib/integration-pages";
import { MARKETPLACE_LISTINGS } from "@/lib/marketplace";

const integration = INTEGRATION_PAGES.claude;
const title = "Live Q&A and polls from Claude";
const description = "Run live Q&A and polls with the AskOne plugin for Claude, turn your session into a recap, or ask the speaker and read your own questions.";

export const metadata = integrationMetadata(integration, title, description);

export default function ClaudePage() {
  return (
    <WorksWithPage
      integration={integration}
      title={title}
      description={description}
      hero={<PairedShots><ProductShot scene="mcp-transcript" /><ProductShot scene="phone" /></PairedShots>}
      primary={{ href: MARKETPLACE_LISTINGS.claudePlugin.url, label: "Get the AskOne plugin for Claude" }}
      start={<>
        Add the AskOne plugin and sign in with your AskOne account. New to AskOne? Sign up when Claude asks you to
        sign in. Anyone with an account can ask and read their own questions. For host tools, choose an
        organization you administer; its workspace is ready on your first authorized host tool call. The plugin
        connects to AskOne’s hosted MCP server and includes the <code>askone</code> skill, which guides
        Claude from preparing your room and polls to writing your recap.
      </>}
    >
      <ReadingText>
        <h2>Run your session</h2>
        <p>Ask Claude to prepare a room and draft your polls. Open the room when you’re ready and share the
          join link. Your audience asks questions, upvotes and answers polls in their browser without an account.</p>
        <p>During the session, ask Claude to launch each poll when its topic comes up, approve or hide waiting
          questions, and mark questions answered.</p>
      </ReadingText>
      <ReadingText>
        <h2>Recap what the audience asked</h2>
        <p>Ask Claude to close the room, draft a FAQ from the approved and answered questions, and write
          a short report with the poll results and questions you still need to follow up on.</p>
      </ReadingText>
      <ReadingText>
        <h2>Ask a question as a participant</h2>
        <p>Give Claude the room code or link to send your question to the speaker or check your own questions,
          their status and any written host replies. Your question appears without a name.
          The room&rsquo;s hosts and moderators never see your account or email.</p>
      </ReadingText>
    </WorksWithPage>
  );
}
