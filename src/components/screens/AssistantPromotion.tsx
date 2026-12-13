"use client";

import { useOrganization } from "@clerk/nextjs";
import { Btn, Cluster, Panel, PanelHead, PanelNote, PanelPane, PanelSplit, PanelSubtitle, PanelTitle, Stack } from "@/components/kit";
import { AssistantLink } from "@/components/kit/AssistantLink";
import { MARKETPLACE_LISTINGS } from "@/lib/marketplace";

export function AssistantPromotion({ organizationId }: { organizationId: string }) {
  const { organization } = useOrganization();
  const name = organization?.id === organizationId ? organization.name : "this organization";
  return <Panel labelledBy="assistants-title">
    <PanelHead><PanelTitle id="assistants-title">Run your sessions from your AI assistant</PanelTitle></PanelHead>
    <PanelSplit balanced
      left={<PanelPane>
        <Stack>
          <PanelSubtitle>Claude</PanelSubtitle>
          <PanelNote>Ask Claude to prepare rooms and polls, run them during the session and write the recap. Claude works in the organization you choose when you connect it, so choose {name} to see them on this page.</PanelNote>
          <Cluster>
            <AssistantLink assistant="claude" href={MARKETPLACE_LISTINGS.claudePlugin.url}>Get the plugin for Claude</AssistantLink>
            <Btn variant="ghost" size="sm" tap href="/claude" aria-label="How it works with Claude">How it works</Btn>
          </Cluster>
        </Stack>
      </PanelPane>}
      right={<PanelPane>
        <Stack>
          <PanelSubtitle>ChatGPT</PanelSubtitle>
          <PanelNote>Start live Q&amp;A and polls from a ChatGPT conversation. Rooms you start there stay with ChatGPT until you keep them in this organization.</PanelNote>
          <Cluster>
            <AssistantLink assistant="chatgpt" href={MARKETPLACE_LISTINGS.chatgpt.url}>Open AskOne in ChatGPT</AssistantLink>
            <Btn variant="ghost" size="sm" tap href="/chatgpt" aria-label="How it works with ChatGPT">How it works</Btn>
          </Cluster>
        </Stack>
      </PanelPane>}
    />
  </Panel>;
}
