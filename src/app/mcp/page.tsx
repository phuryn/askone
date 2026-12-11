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
const description = "Run live Q&A and polls from Claude, ChatGPT or another MCP client, and recap what the audience said. Use the REST API from your own scripts and integrations.";
const [readScope, writeScope] = API_TOKEN_SCOPES;

export const metadata = integrationMetadata(integration, title, description);

export default function McpPage() {
  return (
    <WorksWithPage
      integration={integration}
      title={title}
      description={description}
      hero={<PairedShots><ProductShot scene="mcp-transcript" /><ProductShot scene="join-wall" /></PairedShots>}
      primary={{ href: MARKETPLACE_LISTINGS.claude.url, label: "Get AskOne for Claude" }}
      listings={[{ href: MARKETPLACE_LISTINGS.chatgpt.url, label: "Get AskOne for ChatGPT" }]}
      supportingLinks={[
        { href: GLAMA_MCP_CONNECTOR, label: "View AskOne on Glama" },
        { href: PUBLIC_REPOSITORY, label: "askone-mcp and issues on GitHub" },
      ]}
      start={<>
        Using ChatGPT? <Link href="/chatgpt">Get the AskOne plugin</Link>. For Claude and other MCP clients,
        you need an AskOne organization. <Link href="/sign-up">Sign up</Link> if you’re new, then
        open your organization’s <Link href="/rooms">Rooms page</Link> once to set up its workspace before connecting
        with OAuth. Add AskOne in Claude from its connectors directory, or add the server to another MCP client;
        then sign in and select an organization you administer. You can
        also use an organization API token, including with the open-source <strong>askone-mcp</strong> server.
      </>}
    >
      <LanderSection>
        <ReadingText>
          <h2>Give your agent the host controls</h2>
          <p>With OAuth or a new organization API token, your agent can open a room, launch polls, approve
            waiting questions and close the room. Share the join link so asking questions and voting stay
            with the audience.</p>
        </ReadingText>
        <ProductShot scene="phone" caption="Example audience room. Asking and voting happen here, on the audience’s phones; an agent’s host credentials cannot ask or vote." />
      </LanderSection>
      <ReadingText>
        <h2>Turn a session into a recap</h2>
        <p>Ask your agent to draft a FAQ from the room’s Q&amp;A or summarize aggregate poll results.</p>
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
