import type { Metadata } from "next";
import { Chip, LanderSection } from "@/components/kit";
import { ReadingText } from "@/components/kit/Reading";
import { ProductPage } from "@/components/screens/ProductPage";
import { ProductShot } from "@/components/screens/ProductShot";
import { AI_MODERATION_MEASUREMENT } from "@/lib/moderation-measurement";
import { MODERATION_CHOICES } from "@/lib/moderation-copy";
import { MAX_MODERATION_CONTEXT } from "@/lib/limits";

const title = "AI moderation";
const description = "Screen incoming questions for abuse and spam before they reach the room. You and your moderators decide what to put back on screen.";

export const metadata: Metadata = { title, description, alternates: { canonical: "/ai-moderation" } };

export default function AiModerationPage() {
  return <ProductPage title={title} description={description}
    primary={{ href: "/sign-up", label: "Start free" }}
    supporting={[{ href: "/docs/moderation", label: "Set up AI moderation" }]}
    hero={<ProductShot scene="create" />}>
    <ReadingText>
      <h2>Choose how questions reach the room</h2>
      <p>AI moderation is the default because it gives a host a first pass without someone watching every question. It’s available on every plan within fair use. An organization administrator can change the setting for each room.</p>
      <ul>{MODERATION_CHOICES.map(({ mode, title, hint }) => <li key={mode}><strong>{title}.</strong> {hint}</li>)}</ul>
    </ReadingText>

    <LanderSection>
      <ReadingText><h2>What happens to a question</h2></ReadingText>
      <dl className="moderation-outcomes">
        <div><dt><Chip>Published</Chip></dt><dd>The question appears on phones and can reach the wall as the room votes.</dd></div>
        <div><dt><Chip>Waiting for a person</Chip></dt><dd>The question waits for the host or a moderator. Only its asker sees it in the audience room.</dd></div>
        <div><dt><Chip>Not accepted</Chip></dt><dd>The asker sees “Not accepted in this room.” A moderator can review and approve it.</dd></div>
      </dl>
    </LanderSection>

    <ReadingText>
      <h2>What the AI sees</h2>
      <p>On the AI setting, the model gets the question text, the room’s name and up to {MAX_MODERATION_CONTEXT} characters of its description. No participant name, cookie or IP address goes with the question. Anything held back stays available for human review, including when the AI is unavailable.</p>
      <p>Display names and new word-cloud answers are screened in every room, including rooms with question moderation off. Each check receives only the name or the answer. A refused name or answer is not saved, and a clearly offensive name also pauses naming for that person for 24 hours.</p>
      <p>{AI_MODERATION_MEASUREMENT}</p>
    </ReadingText>

    <LanderSection>
      <ReadingText>
        <h2>Give your moderators the controls</h2>
        <p>Moderators can approve, reject or send questions back, pin the next one to answer, and leave a comment. They can also ban a participant from the organization’s rooms for 24 hours.</p>
      </ReadingText>
      <ProductShot scene="window" />
    </LanderSection>
  </ProductPage>;
}
