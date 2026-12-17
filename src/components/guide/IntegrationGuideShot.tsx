import {
  Btn, By, Cluster, Icon, Label, Marquee, MarqueeFoot, MonoAction,
  Panel, PanelCount, PanelHead, PanelTitle, ProjectorList, ProjectorQuestion, Qr, QRow, QuestionAgeText, Stack,
} from "@/components/kit";
import { Shot } from "@/components/kit/Shot";
import { MEET_PRESENT_WALL } from "@/lib/embed";
import { SLIDES_COPY as slides } from "@/lib/google-slides-copy";
import { joinCodePicture } from "@/lib/qr-picture";
import { QUESTION_CONTROLS } from "@/lib/question-controls";
import { SAMPLE_ROOM as room, sampleJoinUrl } from "@/lib/shot-samples";
import { Copy, Hourglass } from "lucide-react";
import { GuideJoinCode, ShotPanel } from "./GuidePictureParts";

function ExampleWall() {
  const { text, votes, age } = room.questions[0];
  return <div className="shot__wall" data-theme="dark">
    <p>{room.name}</p>
    <ProjectorList><ProjectorQuestion rank="01" text={text} votes={votes} answered={false} age={<QuestionAgeText>{age}</QuestionAgeText>} /></ProjectorList>
  </div>;
}

function MeetingHostPanel({ meet }: { meet: boolean }) {
  const address = sampleJoinUrl(room.code).replace(/^https?:\/\//, "");
  const questions = room.questions.length + 1;
  return <Stack gap="var(--s-3)">
    <ShotPanel title={room.name} badge="Live">
      <Marquee code={room.code} label={<Label>Room code</Label>}>
        <div className="copy-link">
          <span className="address">{address}</span>
          <MonoAction type="button" icon aria-label="Copy join link"><Icon glyph={Copy} /></MonoAction>
        </div>
        <MarqueeFoot>{questions} questions</MarqueeFoot>
      </Marquee>
      <Btn type="button" variant="primary" disabled={meet}>{meet ? "Shared with the call" : "Present the wall"}</Btn>
    </ShotPanel>
    {!meet && <Panel as="div">
      <PanelHead><PanelTitle as="p">Waiting for you</PanelTitle><PanelCount>1</PanelCount></PanelHead>
      <QRow variant="pending" gutter={<Icon glyph={Hourglass} />} text={room.waiting}
        meta={<By>A participant<QuestionAgeText>{room.waitingAge.replace(" · ", " · waiting ")}</QuestionAgeText></By>}
        vote={null} actions={<><Btn type="button" variant="primary" size="sm">{QUESTION_CONTROLS.approve}</Btn>
          <Btn type="button" variant="ghost" size="sm">Hide</Btn></>} />
    </Panel>}
  </Stack>;
}

function SlidesSidebar() {
  const url = sampleJoinUrl(room.code);
  return <div className="shot__meeting">
    <ShotPanel title={slides.joinSection}>
      <p>{slides.joinIntro}</p>
      <Btn type="button" variant="primary">{slides.insert}</Btn>
      <Btn type="button" variant="ghost">{slides.update}</Btn>
    </ShotPanel>
    <div className="shot__slide">
      <Stack gap="var(--s-2)">
        <p>{slides.joinTitle}</p>
        <span className="guide-slide-code">{room.code}</span>
        <span>{url.replace(/^https?:\/\//, "")}</span>
        <span>{slides.joinHint}</span>
      </Stack>
      <Qr code={joinCodePicture(url)} />
    </div>
  </div>;
}

function RoomTranscript({ agent }: { agent: boolean }) {
  const join = sampleJoinUrl(room.code).replace(/^https?:\/\//, "");
  return <div className="shot__chat">
    <div className="guide-transcript-prompt"><Label>You</Label><p>Open a Q&amp;A room for my workshop.</p></div>
    <div>
      <Cluster><Label>Assistant</Label>{agent && <span className="guide-tool-name">create_room</span>}</Cluster>
      {agent
        ? <p>I opened {room.name} in your organization. Here’s the join link.</p>
        : <p>Your live Q&amp;A room is open. Share the audience link {join}.</p>}
      <ShotPanel title={room.name} badge="Live">
        <GuideJoinCode />
        {agent && <Cluster><Btn type="button" variant="ghost" size="sm">Open as a participant</Btn></Cluster>}
      </ShotPanel>
    </div>
  </div>;
}

const pictures = {
  zoom: { frame: "meeting", label: "Zoom · AskOne host panel", caption: "The host’s AskOne panel has the room code and join link. Present the wall opens the view to share with the meeting.", content: <MeetingHostPanel meet={false} /> },
  meet: { frame: "meeting", label: "Google Meet · main stage and AskOne side panel", caption: `After selecting ${MEET_PRESENT_WALL}, the host sees the wall on the main stage and keeps their room in the AskOne side panel.`, content: <div className="shot__meeting"><ExampleWall /><MeetingHostPanel meet /></div> },
  slides: { frame: "slide", label: "Google Slides · AskOne sidebar and join slide", caption: "The AskOne sidebar inserts a join slide or updates existing AskOne slides. The audience sees the room code, address and QR code.", content: <SlidesSidebar /> },
  chatgpt: { frame: "chat", label: "ChatGPT · example AskOne result", caption: "The plugin created this open Q&A room and returned the audience link. The host can share it with people who do not use ChatGPT.", content: <RoomTranscript agent={false} /> },
  mcp: { frame: "chat", label: "AI agent and AskOne console", caption: "An agent used create_room to open a room in its connected organization and returned its audience link. The host sees the room in their console.", content: <RoomTranscript agent /> },
} as const;

export function IntegrationGuideShot({ service }: { service: keyof typeof pictures }) {
  const { frame, label, caption, content } = pictures[service];
  return <Shot frame={frame} label={label} caption={caption}>{content}</Shot>;
}
