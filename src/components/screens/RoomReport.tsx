import {
  Meter, Meters, Panel, PanelHead, PanelNote, PanelPane,
  PanelSubtitle, PanelTitle, Stack, Survey,
} from "@/components/kit";
import { engagementLabel, type RoomReport as Report } from "@/lib/room-report";
import { screenBatch } from "@/lib/surveys";
import { ClosedSurveyScreens } from "./ClosedSurveyScreens";
import { WordCloudSubmissions } from "./WordCloudSubmissions";

/** Current member aggregates, independent of survey management or public reveal.
 * The caller mounts this on the closed console only, after room:read. */
export function RoomReport({ report, code, canSurvey }: { report: Report; code: string; canSurvey: boolean }) {
  const onScreens = new Set(screenBatch(report.surveys).map(survey => survey.id));
  return <Panel labelledBy="room-report-title">
    <PanelHead><PanelTitle id="room-report-title">Report</PanelTitle></PanelHead>
    <PanelPane><Stack>
      <Meters cols={2}>
        <Meter label="Participants" value={report.participants} />
        <Meter label="Engagement" value={engagementLabel(report)} foot={`${report.engaged} of ${report.participants} engaged`} />
      </Meters>
      <PanelNote>This session. Moderation after closing can change these figures.</PanelNote>
      <PanelNote>Someone is counted when they ask, vote, set a name or answer a survey — even if that action was then refused. A phone that only read the room is not counted.</PanelNote>
      <PanelNote>Engaged counts each person once for asking, casting a vote they still hold, or answering a survey in this session.</PanelNote>
    </Stack></PanelPane>
    <PanelPane divided><Stack>
      <PanelSubtitle>Questions</PanelSubtitle>
      <Meters quiet>
        <Meter label="Approved" value={report.questions.approved} />
        <Meter label="Answered" value={report.questions.answered} />
        <Meter label="Waiting" value={report.questions.waiting} />
        <Meter label="Hidden" value={report.questions.hidden} />
      </Meters>
    </Stack></PanelPane>
    <PanelPane divided><Stack>
      <PanelSubtitle>Participation</PanelSubtitle>
      <Meters cols={3} quiet>
        <Meter label="Upvotes" value={report.upvotes} />
        <Meter label="Askers" value={report.askers} />
        <Meter label="Voting now" value={report.votingNow} />
      </Meters>
      <PanelNote>Upvotes include votes carried with questions and exclude hidden questions. Askers include participants whose questions are hidden. Voting now counts people who cast a vote in this session and still hold it.</PanelNote>
    </Stack></PanelPane>
    <PanelPane divided><Stack>
      <PanelSubtitle>Survey results</PanelSubtitle>
      {report.surveys.length === 0 ? <PanelNote>No surveys in this session.</PanelNote> : report.surveys.map(survey =>
        <Survey key={survey.id} collapsible
          {...survey} headingId={`report-survey-${survey.id}`}>
          {canSurvey && <ClosedSurveyScreens code={code} surveyId={survey.id} resultsPublic={survey.resultsPublic} current={onScreens.has(survey.id)} />}
          {canSurvey && survey.kind === "word_cloud" && <WordCloudSubmissions code={code} survey={survey} />}
        </Survey>)}
    </Stack></PanelPane>
  </Panel>;
}
