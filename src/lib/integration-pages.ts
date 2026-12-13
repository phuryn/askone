import type { Metadata } from "next";

export const INTEGRATION_PAGES = {
  zoom: { label: "Zoom", href: "/zoom", guide: "/docs/zoom" },
  meet: { label: "Google Meet", href: "/google-meet", guide: "/docs/meet" },
  slides: { label: "Google Slides", href: "/google-slides", guide: "/docs/slides" },
  chatgpt: { label: "ChatGPT", href: "/chatgpt", guide: "/docs/chatgpt" },
  claude: { label: "Claude", href: "/claude", guide: "/docs/claude" },
  mcp: { label: "MCP and API", href: "/mcp", guide: "/docs/mcp" },
} as const;

export type IntegrationPage = (typeof INTEGRATION_PAGES)[keyof typeof INTEGRATION_PAGES];
export const INTEGRATION_LINKS = Object.values(INTEGRATION_PAGES);

export function integrationMetadata(page: IntegrationPage, title: string, description: string): Metadata {
  // The root share metadata derives the Open Graph title and description.
  return { title, description, alternates: { canonical: page.href } };
}
