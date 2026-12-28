import { ArrowUpRight, Check, Copy, Ellipsis, Hourglass, MessageSquarePlus, Pin, ShieldCheck, Trash, UserX, X } from "lucide-react";
import type { CSSProperties } from "react";
import {
  Btn, Chip, Choice, Choices, Cluster, Field, FieldInput, FieldLine, FieldSend, Icon,
  Label, MonoAction, Panel, PanelHead, PanelNote, PanelPane, PanelTitle, QRow, QuestionAgeText, RoomHead, Stack, Vote, VoteCount,
} from "@/components/kit";
import { Shot } from "@/components/kit/Shot";
import { AnswersByEmailCheck, EmailWaitingGroup, EmailWaitingMark, FollowOffer } from "@/components/screens/AnswerEmailControls";
import { ProductShot } from "@/components/screens/ProductShot";
import { inConsoleMenu, ROOM_ACTIONS, roomActionsFor, roomClosePrompt } from "@/components/screens/room-actions";
import { BRAND_PRESETS, brandScale } from "@/lib/brand-scale";
import { BRAND_SCHEMES } from "@/lib/brand-scale";
import { BRAND_OPTIONS } from "@/lib/branding";
import { MODERATION_CHOICES } from "@/lib/moderation-copy";
import { QUESTION_CONTROLS as question } from "@/lib/question-controls";
import { ROOM_LABELS } from "@/lib/room-copy";
import { SAMPLE_ROOM as room } from "@/lib/shot-samples";
import { GuideJoinCode, ShotPanel } from "./GuidePictureParts";
import { SurveyGuideShot } from "./SurveyGuideShot";

const roomAction = Object.fromEntries(ROOM_ACTIONS.map(action => [action.id, action.label])) as Record<typeof ROOM_ACTIONS[number]["id"], string>;

function Join() {
  return <Panel as="div"><PanelPane>
    <GuideJoinCode label="Join code for participants">
      <Cluster>
        <MonoAction type="button" icon aria-label="Copy link"><Icon glyph={Copy} /></MonoAction>
        <MonoAction type="button" btn>Download QR</MonoAction>
        <Btn type="button" variant="ghost" tap>Open as a participant <Icon glyph={ArrowUpRight} /></Btn>
      </Cluster>
    </GuideJoinCode>
  </PanelPane></Panel>;
}

function DisplayName() {
  return <Stack gap="var(--s-3)">
    <RoomHead as="div" name={room.name} live showTheme={false} stats={[]} />
    <Field
      input={<FieldLine value="Alex" readOnly aria-label="Your display name" />}
      send={<FieldSend type="button">Save</FieldSend>}
    />
  </Stack>;
}

function ModerationSettings() {
  return <ShotPanel title="Room settings">
    <Label>Moderation</Label>
    <Choices label="Moderation mode">
      {MODERATION_CHOICES.map(choice => <Choice key={choice.mode} selected={choice.mode === "ai"}
        title={choice.title} hint={choice.hint} badge={"badge" in choice ? choice.badge : undefined} />)}
    </Choices>
  </ShotPanel>;
}

function Rejected() {
  return <Panel as="div">
    <PanelHead><PanelTitle as="p">Rejected by AI (1)</PanelTitle></PanelHead>
    <PanelPane actions>
      <PanelNote>Delete them when you have checked them.</PanelNote>
      <Btn type="button" variant="danger" size="sm"><Icon glyph={Trash} /> Delete 1…</Btn>
    </PanelPane>
    <QRow variant="pending" gutter={<Icon glyph={X} />} text="Is this session open to anyone?"
      meta={<><Chip>Rejected by AI</Chip><QuestionAgeText>3 min ago</QuestionAgeText></>} vote={<VoteCount count={0} />}
      actions={<MonoAction type="button" btn><Icon glyph={ShieldCheck} /> {question.approve}</MonoAction>} />
  </Panel>;
}

function ModeratorQueue() {
  const top = room.questions[0];
  return <Panel as="div">
    <PanelHead><PanelTitle as="p">Questions</PanelTitle></PanelHead>
    <QRow variant="pending" gutter={<Icon glyph={Hourglass} />} text={room.waiting}
      meta={<Chip tone="live">Waiting for you<QuestionAgeText>{room.waitingAge}</QuestionAgeText></Chip>} vote={<VoteCount count={0} />}
      actions={<><Btn type="button" variant="primary" size="sm">{question.approve}</Btn>
        <MonoAction type="button">{question.reject}</MonoAction></>} />
    <QRow gutter="01" text={top.text} meta={<QuestionAgeText>{top.age}</QuestionAgeText>} vote={<VoteCount count={top.votes} />}
      actions={<><MonoAction type="button">{question.pin}</MonoAction>
        <MonoAction type="button">{question.markAnswered}</MonoAction></>} />
  </Panel>;
}

function EmailWaiting() {
  const sample = room.questions[1];
  return <Panel as="div">
    <EmailWaitingGroup count={1} picture />
    <QRow gutter="01" text={sample.text} vote={<VoteCount count={sample.votes} />}
      meta={<><EmailWaitingMark /><QuestionAgeText>{sample.age}</QuestionAgeText></>}
      actions={<>
        <MonoAction type="button" btn><Icon glyph={MessageSquarePlus} size={12} /> {question.comment}</MonoAction>
        <MonoAction type="button" btn><Icon glyph={Check} size={12} /> {question.markAnswered}</MonoAction>
        <MonoAction type="button" btn><Icon glyph={Pin} size={12} /> {question.pin}</MonoAction>
      </>} />
  </Panel>;
}

function Ban() {
  return <ShotPanel title="Ban them from every room this workspace owns for 24 hours?">
    <PanelNote>Their existing questions and word cloud responses are hidden. They can take part again when the 24-hour ban ends.</PanelNote>
    <Cluster><Btn type="button" variant="danger"><Icon glyph={UserX} /> Ban</Btn><Btn type="button" variant="ghost">Cancel</Btn></Cluster>
  </ShotPanel>;
}

function Close() {
  const prompt = roomClosePrompt(false);
  return <ShotPanel title={prompt.title}>
    <PanelNote>{prompt.description}</PanelNote>
    <Cluster><Btn type="button" variant="danger">{prompt.label}</Btn><Btn type="button" variant="ghost">Cancel</Btn></Cluster>
  </ShotPanel>;
}

const closedActions = roomActionsFor("closed", { canManage: true });

function Reopen() {
  return <ShotPanel title={room.name} badge="Closed">
    <Cluster>
      {closedActions.filter(action => !inConsoleMenu(action)).map(({ id, glyph, label }) =>
        <Btn key={id} type="button" size="sm" tap variant={id === "reopen" ? "primary" : "ghost"}><Icon glyph={glyph} size={15} /> {label}</Btn>)}
      <MonoAction type="button" icon aria-label="More actions"><Icon glyph={Ellipsis} size={14} /></MonoAction>
    </Cluster>
  </ShotPanel>;
}

function Export() {
  return <ShotPanel title="More actions">
    <Stack gap="var(--s-2)">
      {closedActions.filter(inConsoleMenu).map(({ id, label, glyph }) =>
        <Btn type="button" variant="ghost" size="sm" tap key={id}><Icon glyph={glyph} size={15} /> {label}</Btn>)}
    </Stack>
  </ShotPanel>;
}

function BrandingEntry() {
  return <ShotPanel title="Rooms">
    <Cluster>
      <Btn type="button" variant="ghost">Branding</Btn>
      <Btn type="button" variant="primary">New room</Btn>
    </Cluster>
  </ShotPanel>;
}

function BrandingColours() {
  return <ShotPanel title="Colours">
    <Choices label="Colour scheme">
      {BRAND_SCHEMES.map(option => <Choice key={option} selected={option === "lake"}
        title={BRAND_OPTIONS[option].name} hint={BRAND_OPTIONS[option].description} />)}
    </Choices>
    <Cluster><Btn type="button" variant="primary">Save</Btn></Cluster>
  </ShotPanel>;
}

function BrandingLogo() {
  return <ShotPanel title="Logo">
    <PanelNote>Add a logo to show it above the room’s name on phones and on the wall.</PanelNote>
    <Cluster><Btn type="button" variant="ghost">Choose</Btn><Btn type="button" variant="ghost">Upload</Btn></Cluster>
    <PanelNote>workshop-mark.png</PanelNote>
  </ShotPanel>;
}

function BrandingPreview() {
  const palette = brandScale(BRAND_PRESETS.lake);
  const top = room.questions[0];
  return <ShotPanel title="Audience preview" badge={BRAND_OPTIONS.lake.name}>
    <div className="guide-brand-previews">
      {(["light", "dark"] as const).map(theme => <div key={theme} className="brand-preview" data-theme={theme}
        style={palette[theme].tokens as CSSProperties}>
        <div className="brand-preview__caption"><Label>{theme === "light" ? "Light phone" : "Dark phone"}</Label></div>
        <RoomHead as="div" name={room.name} live showTheme={false} stats={[]} />
        <QRow gutter="01" text={top.text} meta={<QuestionAgeText>{top.age}</QuestionAgeText>} vote={<Vote type="button" count={top.votes} on />} />
        <Field input={<FieldInput aria-label="Ask a question" placeholder="Ask a question" />}
          send={<FieldSend type="button">{question.ask}</FieldSend>} />
      </div>)}
    </div>
  </ShotPanel>;
}

const scenes = {
  "answer-setting": {
    label: `${ROOM_LABELS.settings} · Admin`,
    caption: "The switch saves your choice for this room as soon as you change it.",
    content: <Panel as="div"><PanelPane><AnswersByEmailCheck picture /></PanelPane></Panel>,
  },
  "email-waiting": {
    label: `${ROOM_LABELS.moderate} · Closed room`,
    caption: "One question on this page still needs a written answer. The mark disappears when you save a public comment.",
    content: <EmailWaiting />,
  },
  "follow-offer": {
    label: "After asking · Phone",
    caption: "Your room stays open while you sign up or sign in.",
    content: <Panel as="div"><PanelPane><Stack gap="var(--s-3)"><FollowOffer /></Stack></PanelPane></Panel>,
  },
  join: { label: "Console · join details", caption: "Copy the room link or download the QR code for a slide.", content: <Join /> },
  "display-name": { label: "Phone · audience", caption: "The audience’s question box switches to a display name field with a Save button.", content: <DisplayName /> },
  "moderation-settings": { label: "Room settings · administrator", caption: "The administrator’s room settings show AI moderation selected and the two other choices.", content: <ModerationSettings /> },
  "moderator-queue": { label: "Console · moderator", caption: "A moderator can approve or reject a waiting question, or pin or mark an approved question answered.", content: <ModeratorQueue /> },
  "moderator-rejected": { label: "Console · moderator", caption: "The expanded AI rejection list lets a moderator approve a question the AI got wrong, or delete what is left.", content: <Rejected /> },
  "moderator-ban": { label: "Console · moderator", caption: "The confirmation explains the 24-hour ban and what happens to existing questions and word cloud responses.", content: <Ban /> },
  close: { label: "Console · administrator", caption: "The close confirmation says what stops, what stays and that you can reopen the room.", content: <Close /> },
  reopen: { label: "Closed room · administrator", caption: "Reopen for participants starts a new session on the same code and link.", content: <Reopen /> },
  duplicate: { label: "Rooms · administrator", caption: "Duplicate is available in the room’s menu and creates an upcoming room with a new code.", content: <ShotPanel title={room.name} badge="Past"><Cluster><Icon glyph={Ellipsis} /><MonoAction type="button" btn><Icon glyph={Copy} /> {roomAction.duplicate}</MonoAction></Cluster></ShotPanel> },
  export: { label: "Console · administrator", caption: "Open the … menu in a closed room to download either CSV, copy the answers link or duplicate the room.", content: <Export /> },
  "branding-entry": { label: "Rooms · administrator", caption: "The Branding shortcut on the Rooms page also opens your organization’s Branding settings.", content: <BrandingEntry /> },
  "branding-colours": { label: "Branding · administrator", caption: "Example scheme choices with Lake selected and the Premium Save button below.", content: <BrandingColours /> },
  "branding-logo": { label: "Branding · logo", caption: "The Logo panel after choosing a file, ready to upload.", content: <BrandingLogo /> },
  "branding-preview": { label: "Branding · audience preview", caption: "Example light and dark phone previews using the Lake scheme.", content: <BrandingPreview /> },
} as const;

type Scene = keyof typeof scenes | Parameters<typeof SurveyGuideShot>[0]["scene"] | "phone" | "wall" | "join-wall" | "invite-moderator";

export function GuideShot({ scene }: { scene: Scene }) {
  switch (scene) {
    case "phone": case "wall": case "join-wall":
      return <ProductShot scene={scene} />;
    case "invite-moderator":
      return <ProductShot scene="rooms" caption="Example Rooms list. Above it on the page, the organization switcher opens Manage, where Members invites people." />;
    case "survey-editor": case "survey-draft": case "survey-answer": case "survey-live":
    case "survey-closed": case "survey-wall": case "survey-report":
      return <SurveyGuideShot scene={scene} />;
    default: {
      const { label, caption, content } = scenes[scene];
      const phone = scene === "display-name" || scene === "follow-offer";
      return <Shot frame={phone ? "phone" : "window"} label={label} caption={caption}>{content}</Shot>;
    }
  }
}
