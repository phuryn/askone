import Link from "next/link";
import { LanderSection } from "@/components/kit";
import { PairedShots, ReadingText } from "@/components/kit/Reading";
import { ProductShot } from "@/components/screens/ProductShot";
import { WorksWithPage } from "@/components/screens/WorksWithPage";
import { API_TOKEN_SCOPES } from "@/lib/api-contract";
import { INTEGRATION_PAGES, integrationMetadata } from "@/lib/integration-pages";
import { GLAMA_MCP_CONNECTOR, MARKETPLACE_LISTINGS } from "@/lib/marketplace";
import { PUBLIC_REPOSITORY } from "@/lib/structured-data";

const integration = INTEGRATION_PAGES.mcp;
const title = integration.label;
const description = "Connect an MCP client to run live Q&A and polls, or ask the speaker and read your own questions. Use the REST API from your own scripts and integrations.";
const [readScope, writeScope] = API_TOKEN_SCOPES;

export const metadata = integrationMetadata(integration, title, description);

export default function McpPage() {
  return (
    <WorksWithPage
      integration={integration}
      title={title}
      description={description}
      hero={<PairedShots><ProductShot scene="mcp-transcript" /><ProductShot scene="join-wall" /></PairedShots>}
      listings={[{ href: MARKETPLACE_LISTINGS.chatgpt.url, label: "Get AskOne for ChatGPT" }]}
      supportingLinks={[
        { href: GLAMA_MCP_CONNECTOR, label: "View AskOne on Glama" },
        { href: PUBLIC_REPOSITORY, label: "askone-mcp and issues on GitHub" },
      ]}
      start={<>
        Add the server to your MCP client, then sign in with your AskOne account. If you’re new,
        sign up when your client asks you to sign in. Anyone with an account can ask and read their own questions.
        For host tools, select an organization you administer. AskOne sets up its workspace on your first authorized host tool call.
        You can also use an organization API token for host tools, including with the open-source <strong>askone-mcp</strong> server. For plugin setup, see{" "}
        <Link href={INTEGRATION_PAGES.claude.href}>AskOne for Claude</Link> or{" "}
        <Link href={INTEGRATION_PAGES.chatgpt.href}>AskOne for ChatGPT</Link>.
      </>}
    >
      <LanderSection>
        <ReadingText>
          <h2>Give your agent the host controls</h2>
          <p>With an organization admin signed in through OAuth or a new organization API token, your agent can open a room, launch polls, approve
            waiting questions and close the room. Share the join link with your audience.</p>
        </ReadingText>
        <ProductShot scene="phone" caption="Example audience room. Participants can ask, upvote and answer polls from their phones." />
      </LanderSection>
      <ReadingText>
        <h2>Turn a session into a recap</h2>
        <p>Ask your agent to draft a FAQ from the room’s Q&amp;A or summarize aggregate poll results.</p>
      </ReadingText>
      <ReadingText>
        <h2>Ask a question as a participant</h2>
        <p>Sign in with your AskOne account and give your agent the room code or link to send your question
          to the speaker or check your own questions, their status and any written host replies. Your question appears without a name.
          The room&rsquo;s hosts and moderators never see your account or email.</p>
      </ReadingText>
      <ReadingText>
        <h2>REST API</h2>
        <p>Use the JSON API from a script or integration to manage rooms and surveys, moderate questions, and read Q&amp;A and survey results. The REST API accepts organization API tokens only. OAuth is available through MCP.</p>
        <p>Organization administrators can create a token in API tokens. GET requests require <code>{readScope}</code>. POST requests also require <code>{writeScope}</code>. Older read-only tokens still work for reads.</p>
        <p><Link href={integration.guide}>Guide to API tokens, endpoints and requests</Link></p>
      </ReadingText>
    </WorksWithPage>
  );
}
