import type { Metadata } from "next";
import Link from "next/link";
import { ProseBox } from "@/components/kit";
import { DocsGuide, DocsSection } from "@/components/DocsGuide";
import { IntegrationGuideShot } from "@/components/guide/IntegrationGuideShot";
import { docsEntry, docsTitle } from "@/lib/docs";
import { ZoomRetention } from "@/components/ZoomRetention";
import { ZOOM_HANDOFF_MAX_AGE, ZOOM_KEEP_ACTION } from "@/lib/zoom-policy";
import { INTEGRATION_PAGES } from "@/lib/integration-pages";
import { MARKETPLACE_LISTINGS } from "@/lib/marketplace";
import { siteHost } from "@/lib/site-url";

/* The host a reader types or sees: `askone.org` in production, the hosted
   development site's own on that site (`2026-12-04`). */
const HOST = siteHost();

const GUIDE = docsEntry("/docs/chatgpt");
const sections = {
  add: { id: "add", title: "Adding the plugin" },
  requests: { id: "requests", title: "What you can ask for" },
  run: { id: "run", title: "Running the session" },
  access: { id: "access", title: "What the plugin can and cannot see" },
  remove: { id: "remove", title: "Removing the plugin" },
  retention: { id: "retention", title: "Keeping and deleting your data" },
  terms: { id: "terms", title: "Terms" },
} as const;

/** Bump when the instructions change, not when the file does (see /docs/zoom). */
const GUIDE_UPDATED = "26 December 2026";

export const metadata: Metadata = {
  title: docsTitle(GUIDE),
  alternates: { canonical: GUIDE.href },
  description: GUIDE.summary,
};

const CONTACT_EMAIL = process.env.NEXT_PUBLIC_LEGAL_CONTACT_EMAIL || "";

/** The support page the ChatGPT plugin listing points at, written for a
 *  reviewer as much as for a host. In the sitemap with the other setup guides
 *  since L44 (`src/lib/docs.ts`); the docs index, /support, the ChatGPT Works
 *  with page and three guides link it, and its first step links the published
 *  plugin. The tools it describes are the ones
 *  `src/lib/chatgpt-plugin.ts` declares, pinned by
 *  `tests/unit/docs-chatgpt.test.ts`. Anonymous-room retention is the shared
 *  statement privacy and terms publish. */
export default function ChatGptDocsPage() {
  return (
    <DocsGuide
      entry={GUIDE} updated={GUIDE_UPDATED}
      details={{
        facts: {
          who: "ChatGPT user with the AskOne plugin",
          plan: "Free limits for rooms started from the plugin.",
          audience: "ChatGPT with the plugin, or a browser with cookies enabled. No AskOne account needed.",
        },
        contents: Object.values(sections),
        product: { href: "/chatgpt", title: "AskOne for ChatGPT" },
      }}
      intro={<>
        <p>
          AskOne is live audience Q&amp;A and polling. The AskOne plugin lets you create a room or a
          poll from a ChatGPT conversation and share a link: your audience opens it on their phones,
          asks questions anonymously, upvotes and answers polls, with no account and no app. This
          guide covers adding the plugin, using it, and removing it. If you are attending a session,
          you can also ask questions and read their status directly in ChatGPT using the room link.
        </p>
        <p>
          Using Claude? See <Link href={INTEGRATION_PAGES.claude.href}>AskOne for Claude</Link> and follow{" "}
          <Link href={INTEGRATION_PAGES.claude.guide}>the Claude plugin setup guide</Link>.
        </p>
      </>}
      lead={<IntegrationGuideShot service="chatgpt" />}
    >
      <DocsSection {...sections.add}>
        <ol>
          <li>
            Open <a href={MARKETPLACE_LISTINGS.chatgpt.url}>AskOne in the {MARKETPLACE_LISTINGS.chatgpt.marketplace}</a>,
            or in ChatGPT open <strong>Plugins</strong> and search for <strong>AskOne</strong>.
          </li>
          <li>Open its listing and add it. No AskOne account or sign-in is needed.</li>
          <li>Ask for what you need in any conversation, or mention AskOne by name.</li>
        </ol>
      </DocsSection>

      <DocsSection {...sections.requests}>
        <ul>
          <li>
            <strong>A live Q&amp;A room</strong> &mdash; for example &ldquo;Create an anonymous
            Q&amp;A for my webinar tomorrow&rdquo;. You get three links: one to share with your
            audience, a projector page to show on a screen or in a screen share, and a private link
            to your host controls.
          </li>
          <li>
            <strong>A poll, quiz, rating or word cloud</strong> &mdash; for example &ldquo;Make a
            quick poll: pizza or sushi on Friday?&rdquo;. It goes live straight away in your open
            room, or in a new one, which also takes questions. Ask again for each further question.
          </li>
          <li>
            <strong>Results</strong> &mdash; &ldquo;How did my poll go?&rdquo; returns the survey
            results and up to 40 answered and approved questions from your latest room, so ChatGPT can summarise
            them or draft a FAQ.
          </li>
          <li>
            <strong>Closing a room</strong> &mdash; &ldquo;Close my Q&amp;A room&rdquo; stops new questions,
            votes and answers. ChatGPT asks you to confirm first, because a closed room cannot be
            reopened; its questions stay readable until it is deleted.
          </li>
          <li>
            <strong>A new host link</strong> &mdash; each host-controls link works once, within{" "}
            {ZOOM_HANDOFF_MAX_AGE / 60} minutes. Ask for a new one whenever you need it.
          </li>
          <li>
            <strong>Ask a question as a participant</strong> &mdash; for example &ldquo;Ask the
            speaker how to get the slides. The room is {HOST}/r/K7Q2MX&rdquo;. Give ChatGPT
            the room code or the complete link. The code is the six characters after /r/ in
            the link, such as K7Q2MX. Your question may go live, wait for the host to review it,
            or be declined, depending on the room&rsquo;s moderation settings.
          </li>
          <li>
            <strong>Read your own questions</strong> &mdash; &ldquo;What happened to the
            questions I asked in room K7Q2MX?&rdquo; returns your own visible questions asked
            through the plugin with the same ChatGPT account (questions you asked in a browser or
            through Claude are separate), with their statuses, votes, any host comments and the times
            asked and marked answered. You can check your questions after the room closes, until
            it is deleted. ChatGPT cannot read private email replies.
          </li>
        </ul>
      </DocsSection>

      <DocsSection {...sections.run}>
        <ul>
          <li>
            In a room you start through the plugin, every question is screened by AI before anyone sees it. Questions it is unsure about
            wait for you to approve or hide them in your host controls.
          </li>
          <li>
            In the host controls you can also run and close polls and close the room. Open the
            projector page on the screen your audience can see.
          </li>
          <li>
            You can have one open room at a time. If you ask for a new room while one with questions
            or polls is open, ChatGPT offers to close it first; an empty open room is simply reused.
          </li>
        </ul>
      </DocsSection>

      <DocsSection {...sections.access}>
        <p>
          ChatGPT sends AskOne an anonymized identifier that OpenAI creates for this plugin, not
          your name, email address or OpenAI account, and only what each request needs: a room
          name, a poll&rsquo;s question and choices, or a room code or link and the question you want
          to ask as a participant. AskOne does not receive your conversation.
          Results returned to ChatGPT contain question text and vote counts, never participants&rsquo;
          names. When you ask as a participant, hosts and moderators see your question without a name and never
          receive your account details or email address from the plugin. The details are in our{" "}
          <Link href="/privacy">Privacy Policy</Link>.
        </p>
      </DocsSection>

      <DocsSection {...sections.remove}>
        <ol>
          <li>In ChatGPT&rsquo;s settings, open the plugins you have added.</li>
          <li>Select <strong>AskOne</strong> and remove it.</li>
        </ol>
        <ProseBox>
          <p>
            Removing the plugin does not send AskOne a deletion request. Rooms you started follow
            the automatic closure and deletion below. Rooms you kept in an AskOne organization stay
            there, at <Link href="/">{HOST}</Link>.
          </p>
        </ProseBox>
      </DocsSection>

      <DocsSection {...sections.retention}>
        <ZoomRetention />
        <p>
          To keep a room, open your host controls and choose <strong>{ZOOM_KEEP_ACTION}</strong>.
          To have rooms deleted sooner, close them from the host controls or{" "}
          {CONTACT_EMAIL ? (
            <>
              write to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
            </>
          ) : (
            <>write to the postal address under Support.</>
          )}
        </p>
      </DocsSection>

      <DocsSection {...sections.terms}>
        <p>
          Asking the plugin to create a room or a poll accepts our <Link href="/terms">Terms</Link>{" "}
          and <Link href="/privacy">Privacy Policy</Link>. The host of a room is responsible for
          what is shown in it.
        </p>
      </DocsSection>
    </DocsGuide>
  );
}
