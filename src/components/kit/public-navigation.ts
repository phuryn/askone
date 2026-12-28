import { INTEGRATION_LINKS } from "@/lib/integration-pages";
import { STATUS_PAGE_URL } from "@/lib/status-page";
import { PUBLIC_REPOSITORY } from "@/lib/structured-data";

type Destination = { label: string; href: string };
export type MenuDestination = Destination & { description: string };

export const pricing = { label: "Pricing", href: "/pricing" };
export const guides = { label: "Guides", href: "/docs" };
export const publicHeaderPages = [pricing, guides];
// Support carries the mailbox or postal address alongside the issue tracker.
export const support = { label: "Support", href: "/support" };
export const status = { label: "Status", href: STATUS_PAGE_URL };

const productLinks: MenuDestination[] = [
  { label: "Live Q&A", href: "/live-qa", description: "Collect questions and let the audience vote." },
  { label: "Lean Coffee", href: "/lean-coffee", description: "Vote on topics and time each discussion." },
  { label: "Polls, quizzes and word clouds", href: "/polls", description: "Put a question to everyone in the room." },
  { label: "AI moderation", href: "/ai-moderation", description: "Screen incoming questions for abuse and spam." },
  { label: "Custom branding", href: "/custom-branding", description: "Make the room look like yours with Premium." },
];
const product = { id: "product", heading: "Product", links: productLinks };
const join = { label: "Join with a code", href: "/join", description: "Have a code from a session? Enter it here." };

// Short versions of the destination pages' descriptions, keyed by their routes.
const integrationDescriptions: Record<(typeof INTEGRATION_LINKS)[number]["href"], string> = {
  "/zoom": "Run moderated Q&A inside your Zoom meeting.",
  "/google-meet": "Collect questions and run polls in a Meet call.",
  "/google-slides": "Put a Q&A join slide in your deck.",
  "/chatgpt": "Ask ChatGPT to open a Q&A room or run a poll.",
  "/claude": "Host live Q&A and polls and recap the session from Claude.",
  "/mcp": "Run Q&A and polls from an MCP client or the API.",
};

const worksWith = {
  id: "works-with",
  heading: "Works with",
  links: INTEGRATION_LINKS.map(link => ({ ...link, description: integrationDescriptions[link.href] })),
};

function demoLink(demoCode?: string): MenuDestination[] {
  return demoCode ? [{ label: "Try the demo room", href: `/r/${demoCode}`, description: "Open to everyone, no account needed." }] : [];
}

export function publicHeaderGroups(demoCode?: string) {
  return [
    { ...product, links: [...product.links, ...demoLink(demoCode), join] },
    worksWith,
  ];
}

export function publicFooterGroups(demoCode?: string): { heading: string; links: Destination[] }[] {
  return [
    { ...product, links: [...product.links, pricing, ...demoLink(demoCode), join] },
    worksWith,
    {
      heading: "Resources",
      links: [
        guides,
        { label: "Slido alternative", href: "/slido-alternative" },
        { label: "Mentimeter alternative", href: "/mentimeter-alternative" },
        { label: "About", href: "/about" },
        { label: "Brand kit", href: "/brand" },
        support,
        status,
        { label: "GitHub", href: PUBLIC_REPOSITORY },
      ],
    },
  ];
}
