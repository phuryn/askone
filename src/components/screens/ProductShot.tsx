import { Hourglass, ShieldCheck, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import {
  Btn, Chip, FeedInset, PanelNote, Choice, Choices, Cluster, Field, FieldGroup, FieldInput, FieldLine, FieldSend, Icon, Label,
  Marquee, MarqueeFoot, Meter, Meters, MonoAction, Panel, PanelHead, PanelPane, PanelTitle,
  ProjectorList, ProjectorQuestion, Qr, QRow, QuestionAgeText, RoomHead, Stack, Vote, VoteCount,
} from "@/components/kit";
import { votesLine, LEAN_COFFEE } from "@/lib/room-discussion";
import { PhoneTimer, TimerStart, TimerBallotExample } from "./QuestionTimer";
import { Shot, type ShotFrame } from "@/components/kit/Shot";
import { MEET_PRESENT_WALL } from "@/lib/embed";
import { MODERATION_CHOICES } from "@/lib/moderation-copy";
import { joinCodePicture } from "@/lib/qr-picture";
import { QUESTION_CONTROLS } from "@/lib/question-controls";
import { SAMPLE_ROOM as room, sampleJoinUrl } from "@/lib/shot-samples";
import { JoinSlideShot } from "./JoinSlideShot";
import { HIDE_WAITING_QUESTION, ZOOM_PRESENT_WALL } from "./meeting-action-copy";
import { ROOM_ACTIONS } from "./room-actions";

const address = (code: string) => new URL(sampleJoinUrl(code)).host + `/r/${code}`;
const rank = (index: number) => String(index + 1).padStart(2, "0");

function Audience() {
  return <Stack gap="var(--s-3)">
    <RoomHead as="div" name={room.name} live showTheme={false} stats={[]} />
    <div className="shot__questions">
      {room.questions.map(({ text, votes, age }, index) =>
        <QRow key={text} gutter={rank(index)} text={text} meta={<QuestionAgeText>{age}</QuestionAgeText>} vote={<Vote type="button" count={votes} on={index === 0} />} />,
      )}
    </div>
    <Field input={<FieldInput aria-label="Ask a question" placeholder="Ask a question" />}
      send={<FieldSend type="button">{QUESTION_CONTROLS.ask}</FieldSend>} />
  </Stack>;
}

const topic = "Which two items do we drop if the release slips?";

function Discussion() {
  return <Stack gap="var(--s-3)">
    <RoomHead as="div" name="Team Lean Coffee" live showTheme={false} stats={[]} />
    <div className="shot__questions">
      <FeedInset><PanelNote>{votesLine(LEAN_COFFEE.votes, 2)}</PanelNote></FeedInset>
      <QRow gutter="01" text={topic} meta={<PhoneTimer seconds={272} />} vote={<Vote type="button" count={8} on />} />
      <QRow gutter="02" text="Can design review move to Wednesdays?" meta={<QuestionAgeText>6 min ago</QuestionAgeText>}
        vote={<Vote type="button" count={6} on />} />
    </div>
  </Stack>;
}

function StartTopic() {
  return <Panel as="div">
    <PanelHead><PanelTitle as="p">Questions</PanelTitle></PanelHead>
    <QRow gutter="01" text={topic} meta={<QuestionAgeText>7 min ago</QuestionAgeText>} vote={<VoteCount count={8} />}
      actions={<TimerStart minutes={LEAN_COFFEE.minutes} />} />
  </Panel>;
}

function TopicVote() {
  return <div className="shot__questions">
    <QRow gutter="01" text={topic} meta={<PhoneTimer seconds={0} />} actions={<TimerBallotExample />}
      vote={<Vote type="button" count={8} on />} />
  </div>;
}

function JoinCode({ code, framed, label = "Join code" }: { code: string; framed?: boolean; label?: string }) {
  return <Marquee code={code} label={!framed && <Label>{label}</Label>}>
    <MarqueeFoot><span>{address(code)}</span></MarqueeFoot>
  </Marquee>;
}

function Console() {
  const top = room.questions[0];
  return <Panel as="div">
    <PanelHead><PanelTitle as="p">Questions</PanelTitle><Chip tone="live"><Icon glyph={ShieldCheck} size={10} /> 1 waiting</Chip></PanelHead>
    <QRow variant="pending" gutter={<Icon glyph={Hourglass} size={13} />} text={room.waiting}
      meta={<Chip tone="live">Waiting for you<QuestionAgeText>{room.waitingAge}</QuestionAgeText></Chip>} vote={<VoteCount count={0} />}
      actions={<><Btn type="button" variant="primary" size="sm">{QUESTION_CONTROLS.approve}</Btn>
        <MonoAction type="button">{QUESTION_CONTROLS.reject}</MonoAction></>} />
    <QRow gutter={rank(0)} text={top.text} meta={<QuestionAgeText>{top.age}</QuestionAgeText>} vote={<VoteCount count={top.votes} />}
      actions={<><MonoAction type="button">{QUESTION_CONTROLS.pin}</MonoAction>
        <MonoAction type="button">{QUESTION_CONTROLS.markAnswered}</MonoAction></>} />
  </Panel>;
}

function Report() {
  const { approved, answered, waiting } = room.report;
  return <Panel as="div">
    <PanelHead><PanelTitle as="p">Report</PanelTitle><Chip>Closed</Chip></PanelHead>
    <PanelPane><Stack>
      <Label>Questions</Label>
      <Meters cols={3} quiet>
        <Meter label="Approved" value={approved} /><Meter label="Answered" value={answered} />
        <Meter label="Waiting" value={waiting} />
      </Meters>
    </Stack></PanelPane>
  </Panel>;
}

export type DemoJoin = { code: string; url: string };

function Wall({ join = false, demo }: { join?: boolean; demo?: DemoJoin }) {
  return <div className="shot__wall" data-theme="dark">
    <p>{room.name}</p>
    <ProjectorList>{room.questions.map(({ text, votes, age }, index) =>
      <ProjectorQuestion key={text} rank={rank(index)} text={text} votes={votes} answered={false} age={<QuestionAgeText>{age}</QuestionAgeText>} />,
    )}</ProjectorList>
    {join && <div className={demo ? "shot__wall-join shot__wall-join--demo" : "shot__wall-join"}>
      <Qr code={joinCodePicture(demo?.url ?? sampleJoinUrl(room.code))} />
      <Stack gap="var(--s-1)"><Label>Join code</Label><span className="shot__join-code">{demo?.code ?? room.code}</span></Stack>
    </div>}
  </div>;
}

function AnonymousHost({ presentLabel }: { presentLabel?: string }) {
  return <Panel as="div">
    <PanelHead><PanelTitle as="p">{room.name}</PanelTitle><Chip tone="live">Live</Chip></PanelHead>
    <PanelPane><Stack gap="var(--s-3)">
      <Marquee code={room.code} label={<Label>Room code</Label>}>
        <div className="shot__address"><Label>Join link</Label><p>{address(room.code)}</p></div>
      </Marquee>
      {presentLabel && <Btn type="button" variant="primary">{presentLabel}</Btn>}
      <Label>Waiting for you<QuestionAgeText>{room.waitingAge}</QuestionAgeText></Label>
      <p>{room.waiting}</p>
      <Cluster><Btn type="button" variant="ghost" size="sm">{QUESTION_CONTROLS.approve}</Btn>
        <Btn type="button" variant="ghost" size="sm">{HIDE_WAITING_QUESTION}</Btn></Cluster>
    </Stack></PanelPane>
  </Panel>;
}

function Meeting({ children }: { children: ReactNode }) {
  return <div className="shot__integration-layout">{children}</div>;
}

function ZoomHost() {
  return <Meeting>
    <div className="shot__person"><Icon glyph={UserRound} /><Label>Presenter</Label></div>
    <AnonymousHost presentLabel={ZOOM_PRESENT_WALL} />
  </Meeting>;
}

function MeetStage() {
  return <Meeting>
    <div className="shot__meeting-stage"><Label>Main stage</Label><Wall join /></div>
    <AnonymousHost />
  </Meeting>;
}

function Transcript({ tool }: { tool?: "create_room" }) {
  const link = sampleJoinUrl(room.code);
  return <div className="shot__transcript">
    <div><Label>You</Label><p>Open a live Q&amp;A room called {room.name}.</p></div>
    <div>
      <Cluster><Label>Assistant</Label>{tool && <Chip><code>{tool}</code></Chip>}</Cluster>
      <p>Your room <strong>{room.name}</strong> is open.</p>
      <Panel as="div"><PanelPane>
        <dl className="shot__result">
          <div><dt>Join code</dt><dd>{room.code}</dd></div>
          <div><dt>Audience link</dt><dd>{link}</dd></div>
          <div><dt>Projector link</dt><dd>{link}/projector</dd></div>
        </dl>
      </PanelPane></Panel>
    </div>
  </div>;
}

function Rooms() {
  return <Panel as="div">
    <PanelHead><PanelTitle as="p">Rooms</PanelTitle></PanelHead>
    <PanelPane><Stack gap="var(--s-3)">
      <Cluster><Chip>Live</Chip><span>{room.name}</span></Cluster>
      <Cluster><Chip>Upcoming</Chip><span>{room.upcoming.name}</span></Cluster>
    </Stack></PanelPane>
  </Panel>;
}

function NewRoom() {
  return <Panel as="div">
    <PanelHead><PanelTitle as="p">New room</PanelTitle></PanelHead>
    <PanelPane><Stack>
      <FieldGroup label="Name"><FieldLine value={room.upcoming.name} readOnly aria-label="Name" /></FieldGroup>
      <Stack gap="var(--s-2)"><Label>Moderation</Label><Choices label="Moderation mode">
        {MODERATION_CHOICES.map(choice => <Choice key={choice.mode} selected={choice.mode === "ai"} title={choice.title} hint={choice.hint} />)}
      </Choices></Stack>
    </Stack></PanelPane>
  </Panel>;
}

function PreparedRoom() {
  const open = ROOM_ACTIONS.find(action => action.id === "open");
  return <Panel as="div">
    <PanelHead><PanelTitle as="p">{room.upcoming.name}</PanelTitle><Chip>Upcoming</Chip></PanelHead>
    <PanelPane><Stack><JoinCode code={room.upcoming.code} label="Join code for participants" /><Cluster><Btn type="button" variant="primary" size="sm">{open?.label}</Btn></Cluster></Stack></PanelPane>
  </Panel>;
}

const scenes = {
  topic: { frame: "phone", content: Discussion, label: "Phone · audience", caption: "The topic you’re discussing stays first as people vote." },
  "start-topic": { frame: "window", content: StartTopic, label: "Console · host", caption: "Start the timer on the next topic." },
  "topic-vote": { frame: "phone", content: TopicVote, label: "Phone · audience", caption: "When time runs out, everyone gets a say." },
  "join-code": { frame: "code", content: () => <JoinCode code={room.code} framed />, label: "Join code", caption: "Example join code and room address on the wall." },
  phone: { frame: "phone", content: () => <Audience />, label: "Phone · audience", caption: "Example audience room. A participant has upvoted the top question and can ask from the same screen." },
  window: { frame: "window", content: Console, label: "Console · host", caption: "Example host queue. The host can review a waiting question or pin a question to take next." },
  wall: { frame: "wall", content: () => <Wall />, label: "Wall · audience", caption: "Example wall. The approved questions are ranked by votes, with counts on the right." },
  meeting: { frame: "meeting", content: ZoomHost, label: "Meeting · host panel", caption: "Example Zoom call. The host can copy the join link, review waiting questions and present the wall from AskOne’s panel." },
  "zoom-wall": { frame: "meeting", content: () => <Wall join />, label: "Meeting · shared wall", caption: "Example shared wall. Once the host presents in Zoom, the panel becomes the wall with ranked questions and a join QR code." },
  "meet-stage": { frame: "meeting", content: MeetStage, label: "Meeting · main stage and side panel", caption: "Example Meet activity. The wall is on the main stage and the host controls remain in the side panel." },
  "meet-host": { frame: "window", content: () => <AnonymousHost presentLabel={MEET_PRESENT_WALL} />, label: "Side panel · host", caption: "Example side panel. The host starts presenting from the AskOne panel." },
  "anonymous-host": { frame: "window", content: () => <AnonymousHost />, label: "Browser tab · host", caption: "Example host controls. The presenter can approve or hide waiting questions in this browser tab." },
  chat: { frame: "chat", content: () => <Transcript />, label: "Transcript · ChatGPT", caption: "Example plugin reply after opening a room. It gives the host the room code and links for the audience and the wall." },
  "mcp-transcript": { frame: "chat", content: () => <Transcript tool="create_room" />, label: "Transcript · MCP client", caption: "Example agent reply after AskOne’s create_room tool opens a room and returns its links." },
  slide: { frame: "slide", content: JoinSlideShot, label: "Join slide and sidebar", caption: "Example join slide. Attendees get a code, address and QR code. The sidebar carries the slide and host actions." },
  "join-wall": { frame: "wall", content: ({ demo }) => <Wall join demo={demo} />, label: "Wall · audience", caption: "Example wall at the projector address. The audience sees the join QR code and the live questions." },
  report: { frame: "window", content: Report, label: "Report · host", caption: "Example closed-room Report showing the current question totals by status." },
  rooms: { frame: "window", content: Rooms, label: "Rooms · host", caption: "Example Rooms list with a live session and an upcoming one." },
  create: { frame: "window", content: NewRoom, label: "New room · host", caption: "Example New room form with the room name filled in and AI moderation, the default, selected." },
  prepared: { frame: "window", content: PreparedRoom, label: "Upcoming room · host", caption: "Example upcoming room with a shareable join code and the control to open it." },
} satisfies Record<string, { frame: ShotFrame; content: (props: { demo?: DemoJoin }) => React.ReactNode; label: string; caption: string }>;

export function ProductShot({ scene, caption, compact, demo }: {
  scene: keyof typeof scenes; caption?: string; compact?: boolean; demo?: DemoJoin;
}) {
  const { frame, content: Content, label, caption: description } = scenes[scene];
  return <Shot frame={frame} label={label} compact={compact} caption={caption ?? description}><Content demo={demo} /></Shot>;
}
