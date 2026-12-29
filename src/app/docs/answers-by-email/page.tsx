import type { Metadata } from "next";
import Link from "next/link";
import { DocsGuide, DocsSection } from "@/components/DocsGuide";
import { GuideShot } from "@/components/guide/GuideShot";
import { docsEntry } from "@/lib/docs";
import { ROOM_RETENTION } from "@/lib/organization-retention";
import { FREE, PREMIUM } from "@/lib/plan";
import { QUESTION_CONTROLS as question } from "@/lib/question-controls";
import { ANSWER_EMAIL as email, FOLLOW_BATCH, FOLLOW_DELIVERY, FOLLOW_PRIVACY, HOST_INSTRUCTIONS, ROOM_LABELS } from "@/lib/room-copy";

const GUIDE = docsEntry("/docs/answers-by-email");
const sections = {
  hosts: { id: "hosts", title: "For hosts and moderators" },
  replies: { id: "replies", title: "Send the answers" },
  askers: { id: "askers", title: "For people asking questions" },
  answers: { id: "answers", title: "What’s in the email" },
  stop: { id: "stop", title: "How to stop following" },
} as const;

export const metadata: Metadata = {
  title: GUIDE.title,
  alternates: { canonical: GUIDE.href },
  description: GUIDE.summary,
};

export default function AnswersByEmailPage() {
  return <DocsGuide
    entry={GUIDE}
    updated="29 December 2026"
    details={{
      facts: {
        who: "Room admins, moderators and askers",
        plan: `${FREE.planName} and ${PREMIUM.planName}`,
        audience: "A browser with cookies enabled. No account needed to ask.",
      },
      contents: Object.values(sections),
      product: { href: "/live-qa", title: "Live Q&A" },
    }}
    intro={<p>You can follow your questions privately in an organization’s room. {FOLLOW_DELIVERY}</p>}
  >
    <DocsSection {...sections.hosts}>
      <p>
        As an admin, turn on <strong>{email.setting}</strong> in <strong>{ROOM_LABELS.newRoom}</strong> or
        later in <strong>{ROOM_LABELS.settings}</strong>. AskOne remembers your organization’s last choice
        for new rooms. Changing an existing room affects only that room.
      </p>
      <p>
        Turning it off hides the offer to follow, the marks, the send button and the closing reminder.
        AskOne sends nothing from that room while it’s off. Existing follows stay in place and
        resume when you turn it back on.
      </p>
      <p>
        Following works only in organization rooms opened in a browser. It’s unavailable in Zoom,
        Google Meet, Google Slides and ChatGPT rooms, in embeds and in the demo.
      </p>
    </DocsSection>
    <GuideShot scene="answer-setting" />

    <DocsSection {...sections.replies}>
      <p>
        In <strong>{ROOM_LABELS.moderate}</strong>, Answered and Earlier, <strong>{email.waiting}</strong> means
        someone is waiting for a written answer. Choose <strong>{question.approve}</strong> before
        writing a comment on a question still waiting in this session. Earlier lets you reply by email
        to a question that was still waiting when its session ended, without publishing it.
      </p>
      <p>
        Only written answers are emailed. Admins and moderators can write a public{" "}
        <strong>{question.comment}</strong> with or without marking the question answered.{" "}
        <strong>{question.markAnswered}</strong> only changes what the room shows.
        Neither action sends an email. Only an admin can send, whether the room is open or closed.
      </p>
      <p>
        {HOST_INSTRUCTIONS} Check how many answers are ready and how many people they’re for.
        Review each question and its written answer before you confirm.
      </p>
      <p>
        Choose <strong>{email.send}</strong> when your answers are final. It sends every written answer
        that hasn’t been emailed yet. An answer that was emailed is not sent again, even if you edit it.
      </p>
      <p>
        Closing a room never sends answers. If anyone is still waiting for a written answer or an email,
        AskOne tries once to email a short reminder to the member who closes the room in the browser.
        Closing through the API, Claude or ChatGPT sends no reminder.
      </p>
      <p>When your organization or AskOne reaches its daily email limit, reminders stop for the day and you can send your answers tomorrow.</p>
    </DocsSection>
    <GuideShot scene="email-waiting" />

    <DocsSection {...sections.askers}>
      <p>
        {FOLLOW_PRIVACY} The mark tells them someone follows the question.
        A display name you type still appears beside your question. AskOne itself can
        link your account to the questions you ask from this browser in this room.
      </p>
      <p>
        After asking in an open room, choose <strong>{email.follow}</strong>. In the new tab, sign in
        or create a free AskOne account and verify your email. When you sign up, AskOne automatically
        creates an organization of your own. You don’t need to join the host’s organization.
      </p>
      <p>
        Check the room and verified email address, then choose <strong>{email.confirm}</strong>.
        You’ll follow all the questions you ask from this browser in this room, both before and
        after you confirm. Questions asked from another browser or device, or through an AI assistant, aren’t included.
      </p>
    </DocsSection>
    <GuideShot scene="follow-offer" />

    <DocsSection {...sections.answers}>
      <p>
        Each time an admin chooses <strong>{email.send}</strong>, AskOne tries to email you one list for this room
        if there are new written answers for you. It includes earlier written answers, even from before you followed.
        If the admin never sends, you won’t get an answer email.
      </p>
      <p>
        The email pairs only your own questions with the host’s written reply. If the host
        answers aloud, you’ll only get an email about that question if they also write the answer.
        If the host marked questions answered, the email links to Answered. If any are from a past
        session, you get two links, one to this session’s Answered and one to Earlier.
        Nobody else’s question is copied into your email.
      </p>
      <p>
        {FOLLOW_BATCH} If AskOne loses confirmation that the email went out, another send can
        repeat it. Editing or undoing an answer can’t take back an email.
      </p>
    </DocsSection>

    <DocsSection {...sections.stop}>
      <p>
        Choose <strong>{email.stopRoom}</strong> in the browser you used to ask. It works even after
        the room closes or the admin turns the setting off. To stop across all rooms, choose{" "}
        <strong>{email.stopAll}</strong> in an email and confirm. Either way, your questions and votes stay.
      </p>
      <p>
        Following ends when you stop, when AskOne deletes the room or if your account no longer has a verified primary address at send time. {ROOM_RETENTION}
        For more about what AskOne keeps, see the <Link href="/privacy">Privacy Policy</Link>.
      </p>
    </DocsSection>
  </DocsGuide>;
}
