import { ChevronRight } from "lucide-react";
import {
  Btn, Check, Chip, Cluster, Field, FieldGroup, FieldLine, Icon, Label,
  PanelTitle, RoomHead, Stack, TabChoice, TabsChoice,
} from "@/components/kit";
import { Shot } from "@/components/kit/Shot";
import { SAMPLE_ROOM as room } from "@/lib/shot-samples";
import { SURVEY_SCREENS } from "@/lib/surveys";
import { ShotPanel } from "./GuidePictureParts";

const poll = {
  question: "What should we cover next?",
  options: [{ label: "More examples", count: 8 }, { label: "Open discussion", count: 4 }],
  respondents: 12,
};

function Editor() {
  return <ShotPanel title="Surveys">
    <Field inline stacked input={<Stack gap="var(--s-4)">
      <Stack gap="var(--s-2)">
        <Label>Survey type</Label>
        <TabsChoice label="Survey type">
          {["Choice", "Rating", "Quiz", "Word cloud"].map(type => <TabChoice key={type} selected={type === "Choice"}>{type}</TabChoice>)}
        </TabsChoice>
      </Stack>
      <FieldGroup label="Survey question"><FieldLine value={poll.question} readOnly /></FieldGroup>
      {poll.options.map(({ label }, index) => <FieldGroup key={label} label={`Option ${index + 1}`}>
        <FieldLine value={label} readOnly />
      </FieldGroup>)}
      <Check label="Participants see results" defaultChecked />
    </Stack>} send={<Btn type="button" variant="primary">Create survey</Btn>} />
  </ShotPanel>;
}

function Bars() {
  return <div className="survey__options">
    {poll.options.map(({ label, count }) => {
      const percent = count / poll.respondents * 100;
      return <div key={label} className="survey__option">
        <div className="survey__label">{label}</div>
        <div className="survey__result">
          <div className="meter__track survey__bar"><i className="meter__fill" style={{ width: `${percent}%` }} /></div>
          <span className="survey__count"><span className="survey__votes">{count} · </span>{Math.round(percent)}%</span>
        </div>
      </div>;
    })}
  </div>;
}

/** Reuse the survey panel's visual parts with a plain title inside the picture. */
function SurveyCard({ state }: { state: "draft" | "live" | "answer" | "closed" | "wall" }) {
  const chip = state === "draft" ? "Draft" : state === "closed" || state === "wall" ? "Closed survey" : "Live survey";
  return <div className="panel survey">
    <div className="survey__body">
      <div className="survey__head"><Chip tone={chip === "Live survey" ? "live" : undefined}>{chip}</Chip>
        <p className="survey__question">{poll.question}</p></div>
      {state === "answer" ? <div className="survey__options">
        {poll.options.map(({ label }, index) =>
          <Check key={label} type="radio" name="example-poll" label={label} defaultChecked={index === 0} />)}
      </div> : state === "draft"
        ? <div className="survey__options">{poll.options.map(({ label }) => <div key={label} className="survey__label">{label}</div>)}</div>
        : <Bars />}
      <div className="survey__foot">
        {state !== "answer" && state !== "draft" && <p className="survey__summary">{poll.respondents} answered</p>}
        {(state === "draft" || state === "live") && <Check label="Participants see results" defaultChecked />}
        {state === "draft" && <Cluster><Btn type="button" variant="ghost">Edit</Btn><Btn type="button" variant="primary">Launch</Btn></Cluster>}
        {state === "live" && <Cluster><Btn type="button" variant="ghost">Close survey</Btn></Cluster>}
        {state === "answer" && <Cluster><Btn type="button" variant="primary">Answer</Btn></Cluster>}
        {state === "closed" && <><span>{SURVEY_SCREENS.on}</span>
          <Cluster><Btn type="button" variant="ghost">Remove from screens</Btn></Cluster></>}
      </div>
    </div>
  </div>;
}

const scenes = {
  "survey-editor": { frame: "window", label: "Console · survey editor", caption: "A choice survey draft with its question and options filled in, and Participants see results checked.", content: <Editor /> },
  "survey-draft": { frame: "window", label: "Console · draft survey", caption: "An expanded draft in an open room. Launch sends it to the room for answers.", content: <SurveyCard state="draft" /> },
  "survey-answer": { frame: "phone", label: "Phone · audience", caption: "An audience member has picked an option and can select Answer to submit it.", content: <Stack gap="var(--s-3)"><RoomHead as="div" name={room.name} live showTheme={false} stats={[]} /><SurveyCard state="answer" /></Stack> },
  "survey-live": { frame: "window", label: "Console · live survey", caption: "The console shows live totals, a sharing setting and the Close survey button.", content: <SurveyCard state="live" /> },
  "survey-closed": { frame: "window", label: "Console · closed survey", caption: "Remove from screens takes a shared result off phones and the projector while keeping the totals in the console.", content: <SurveyCard state="closed" /> },
  "survey-wall": { frame: "wall", label: "Wall · audience", caption: "The projector shows the shared totals after this survey closes, with no other survey still live.", content: <div className="shot__wall" data-theme="dark"><PanelTitle as="p">{room.name}</PanelTitle><SurveyCard state="wall" /></div> },
  "survey-report": { frame: "window", label: "Report · administrator or moderator", caption: "The closed-room Report lists surveys under Survey results. Expand a survey to read its totals.", content: <ShotPanel title="Report"><p className="panel__subtitle">Survey results</p><div className="panel survey survey--folded"><div className="survey__line"><Icon glyph={ChevronRight} /><Chip>Closed survey</Chip><p className="survey__question">{poll.question}</p><span className="survey__line-meta">{poll.respondents} answered</span></div></div></ShotPanel> },
} as const;

export function SurveyGuideShot({ scene }: { scene: keyof typeof scenes }) {
  const { frame, label, caption, content } = scenes[scene];
  return <Shot frame={frame} label={label} caption={caption}>{content}</Shot>;
}
