import type { CSSProperties } from "react";
import { Field, FieldInput, FieldSend, Label, Marquee, ProjectorList, ProjectorQuestion, ProjectorTitle, QRow, QuestionAgeText, RoomHead, Stack, Survey, Vote } from "@/components/kit";
import { RoomLogo } from "@/components/kit/RoomBrand";
import { Shot } from "@/components/kit/Shot";
import type { BrandScale } from "@/lib/brand-scale";
import { QUESTION_CONTROLS } from "@/lib/question-controls";
import { SAMPLE_ROOM } from "@/lib/shot-samples";

const roomName = "Quarterly Q&A";
const question = "Could we share the recording afterwards?";
const age = <QuestionAgeText>3 min ago</QuestionAgeText>;
const surveyQuestion = "What should we cover next?";
const options = [
  { id: "examples", label: "More examples", position: 0 },
  { id: "discussion", label: "Open discussion", position: 1 },
];
const phoneResults = [{ ...options[0], count: 8 }, { ...options[1], count: 4 }];

const surfaces = ["Light phone", "Dark phone", "Wall"] as const;
type BrandSurface = typeof surfaces[number];

export function BrandPreview({ scale, logoKey, picture = false, only }: {
  scale: BrandScale | null;
  logoKey: string | null;
  picture?: boolean;
  only?: BrandSurface;
}) {
  const previews = (only ? [only] : surfaces).map(label => {
    const wall = label === "Wall";
    const theme = label === "Light phone" ? "light" : "dark";
    const Surface = picture ? "div" : "section";
    const preview = <Surface className={wall ? "brand-preview brand-preview--wall" : "brand-preview"} data-theme={theme}
      data-brand-preview="" aria-label={picture ? undefined : label} key={label}
      style={scale?.[theme].tokens as CSSProperties | undefined}>
        {!picture && <div className="brand-preview__caption"><Label>{label}</Label></div>}
        <div inert={!picture}>
          {wall ? <Stack gap="var(--s-4)">
            <div>
              <RoomLogo logoKey={logoKey} wall />
              <ProjectorTitle as={picture ? "p" : undefined}>{roomName}</ProjectorTitle>
            </div>
            <Marquee code={picture ? SAMPLE_ROOM.code : "TIDE42"} big label={<Label>Join code</Label>} />
            <Survey id="preview-wall" question={surveyQuestion} mode="single" status="live" options={options} large picture={picture}>
              <span>Answer on your phone. The results go up when the survey closes.</span>
            </Survey>
            <ProjectorList>
              <ProjectorQuestion rank="01" text={question} votes={8} answered={false} age={age} />
            </ProjectorList>
          </Stack> : <>
            <RoomHead as={picture ? "div" : undefined} name={roomName} live logoKey={logoKey} showTheme={false} stats={[
              { label: "Active (5m)", value: 24 },
              { label: "Questions", value: 1 },
              { label: "Open", value: "12 min" },
            ]} />
            <Survey id={`preview-${theme}-phone`} question={surveyQuestion}
              mode="single" status="live" options={phoneResults} respondents={12} mine={["examples"]} picture={picture} />
            <QRow gutter="01" text={question} meta={age} vote={<Vote count={8} on />} />
            <Field input={<FieldInput aria-label="Ask a question" placeholder="Ask a question" />}
              send={<FieldSend type="button">{QUESTION_CONTROLS.ask}</FieldSend>} />
          </>}
        </div>
      </Surface>;
    return picture ? <Shot key={label} frame={wall ? "wall" : "phone"} label={`${label} · audience`}
      caption={wall ? "Example branded wall. The projector always uses the dark palette." : `Example room in the ${theme} palette. Participants keep their own theme choice.`}>
      {preview}
    </Shot> : preview;
  });
  if (only) return previews[0];
  return <div className={picture ? "brand-previews brand-previews--shots" : "brand-previews"}>{previews}</div>;
}
