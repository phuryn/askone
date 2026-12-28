import { SurveyPreview } from "./SurveyPreview";
import { audienceSurveys } from "@/lib/surveys";
import { CloseEmailStatus } from "./CloseEmailStatus";
import { OpeningFeedback } from "./ActiveRoomNotice";
import { AutoRefresh } from "./AutoRefresh";
import { FeedPages } from "./FeedPages";
import { questionFeedHref, rankBefore, type FeedOptions, type MemberFeedView } from "@/lib/feed";
import { UserButton } from "@clerk/nextjs";
import { ArrowUpRight, ShieldCheck, Trash } from "lucide-react";
import {
  Bar,
  Btn,
  Chip,
  Cluster,
  Icon,
  Label,
  Lamp,
  Marquee,
  MarqueeFoot,
  MarqueeUrl,
  Meter,
  OnAir,
  Page,
  PageBack,
  PageFoot,
  PageHead,
  Panel,
  PanelHead,
  PanelDisclosure,
  PanelNote,
  PanelPane,
  PanelSplit,
  PanelTitle,
  Screen,
  Stack,
  TabLink,
  TabsNavigation,
} from "@/components/kit";
import type { JoinCode } from "@/lib/qr";
import type { ConsoleQuestion, EarlierPage, HostRoomView, Question, Room, WorkspaceView } from "@/lib/rooms";
import { EarlierQuestions } from "./EarlierQuestions";
import { CopyLink } from "./CopyLink";
import { JoinQr } from "./JoinQr";
import { ModeratedQuestions } from "./ModeratedQuestions";
import { PreparedRoomEditor } from "./PreparedRoomEditor";
import { NextSessionPanel } from "./NextSessionPanel";
import { RoomNameEditor } from "./RoomNameEditor";
import { RoomModeration } from "./RoomModeration";
import { CLOSING_REMINDER, MODERATOR_EMAIL, ROOM_LABELS } from "@/lib/room-copy";
import { RoomAnswersByEmail } from "./RoomAnswersByEmail";
import { RoomDiscussion } from "./RoomDiscussion";
import { SendAnswers } from "./SendAnswers";
import type { AnswerCounts } from "@/lib/answer-mail/send";
import { RoomAiReview } from "./RoomAiReview";
import type { AiReviewProgress } from "@/lib/moderation-copy";
import { RoomDescription } from "./RoomDescription";
import { RoomActions } from "./RoomActions";
import { WorkspaceOrganizationSwitcher } from "./WorkspaceOrganizationSwitcher";
import { automaticOpeningNote, formatRoomStarts, isRepeatingSession } from "@/lib/room-schedule";
import { ROOM_RETENTION } from "@/lib/organization-retention";
import type { Survey } from "@/lib/surveys";
import { SurveysPanel } from "./SurveysPanel";
import { RoomReport } from "./RoomReport";
import { ConsoleSections, type ConsoleSection } from "./ConsoleSections";
import type { RoomReport as Report } from "@/lib/room-report";

/** One room for its members: prepare its details before opening, work its
 * queue while open, and retain the Q&A after closing. Prepared rooms have no
 * audience, meters or moderation queue. Each lifecycle has explicit controls. */
/** `16 min` reads as a figure with its unit in a small, as the approved
 * prototype drew it; `1 h 31 min` keeps the hours inline and the last unit
 * small. No label means an em dash, and no unit. */
function openForValue(openFor: string | null | undefined) {
  if (!openFor) return "—";
  const at = openFor.lastIndexOf(" ");
  return at < 0 ? openFor : <>{openFor.slice(0, at)}<small>{openFor.slice(at + 1)}</small></>;
}

function roomFoot(room: Room, canManage: boolean, { automatic, repeating }: { automatic: boolean; repeating: boolean }) {
  if (room.status === "prepared") {
    if (automatic) return "Share the link in advance. The room page tells people when asking opens.";
    return canManage
      ? "Share the link in advance. Nobody can join until you open the room."
      : "Share the link in advance. Nobody can join until an administrator opens the room.";
  }
  if (room.status === "open") {
    const controls = canManage
      ? "Closing stops questions, votes and survey answers. You can reopen the room."
      : "Only an administrator can close the room or reopen it by hand.";
    return repeating ? controls : `${controls} ${ROOM_RETENTION}`;
  }

  const access = canManage ? "The Q&A remains available to read and export" : "The Q&A remains available to read";
  const adminOnly = "Only an administrator can export it or reopen the room by hand.";
  if (automatic) {
    const controls = canManage ? "You can reopen the room by hand." : adminOnly;
    return `${access}. ${controls} ${automaticOpeningNote("reopens")}`;
  }
  // The schedule is read after the room. A newly saved repeat can supersede its countdown.
  if (room.purgeNote && !repeating) {
    return `${access}, and the room is ${room.purgeNote}. ${canManage ? "You can reopen it before then." : adminOnly}`;
  }
  return `${access}. ${canManage ? "You can reopen the room." : adminOnly}`;
}

export function HostRoom({
  room,
  nextSession,
  answersByEmail,
  discussion,
  timing,
  emailQueueEnabled,
  readyAnswers,
  reminder,
  questions,
  aiRejectedQuestions = [],
  aiRejectedCount = 0,
  roomRejectedCount,
  earlier,
  questionSnapshot = null,
  upNextId = null,
  aiReviewProgress = null,
  aiModerationPaused = false,
  surveys,
  report,
  workspace,
  code, options, view = "moderate", nextCursor, emailSent, emailConfigured, canRetryEmail,
}: {
  room: Room;
  nextSession?: HostRoomView["nextSession"];
  answersByEmail?: boolean;
  discussion?: HostRoomView["discussion"];
  timing?: HostRoomView["timing"];
  emailQueueEnabled?: boolean;
  readyAnswers?: AnswerCounts;
  reminder?: keyof typeof CLOSING_REMINDER;
  emailSent: boolean;
  canRetryEmail: boolean;
  emailConfigured: boolean;
  questions: ConsoleQuestion[];
  aiRejectedQuestions?: Question[];
  aiRejectedCount?: number;
  roomRejectedCount?: number;
  earlier?: EarlierPage;
  questionSnapshot?: string | null;
  upNextId?: string | null;
  aiReviewProgress?: AiReviewProgress | null;
  aiModerationPaused?: boolean;
  surveys: Survey[];
  report: Report | null;
  options: FeedOptions;
  view?: MemberFeedView;
  nextCursor: string | null;
  /** Carries what this caller may do here — resolved from permissions, never
   *  from a role, so this screen and the server can never disagree about who
   *  may close a room (`docs/permissions.md`). */
  workspace: WorkspaceView;
  code: JoinCode;
}) {
  const open = room.status === "open";
  const prepared = room.status === "prepared";
  const closed = room.status === "closed";
  const automatic = !!nextSession?.startsAt && nextSession.autoOpen;
  const repeating = isRepeatingSession(nextSession?.startsAt, nextSession?.repeat);
  const { canManage, canModerate, canBan } = workspace;
  const showEmailQueue = emailQueueEnabled && canModerate && view !== "audience";
  const showSendPanel = showEmailQueue && view === "moderate";
  const views: MemberFeedView[] = canModerate ? ["moderate", "audience", "answered"] : ["moderate"];
  if (earlier?.questionCount) views.push("earlier");
  const joinDetails = <Marquee code={room.code} className="panel__pane" label={<Label>Join code for participants</Label>}>
    {/* Uniformity, not a repair — say so, or the next reader infers a bug here
        that never existed. This foot has one child and no sibling competing for
        width, so the landing's break cannot happen: measured 2026-09-20,
        `askone.org/r/XXXXXX` is 123px inside a 262px container even at 320px,
        identical pinned or bare. The primitive is applied anyway so an address
        in a marquee foot has one rendering, not two that can drift. */}
    <MarqueeFoot><MarqueeUrl><a href={code.url} target="_blank" rel="noreferrer">{code.url.replace(/^https?:\/\//, "")}</a></MarqueeUrl></MarqueeFoot>
    <JoinQr code={code} fileName={room.code} actions={
      <Btn variant="ghost" tap fullLoad href={code.url} target="_blank" rel="noreferrer">Open as a participant <Icon glyph={ArrowUpRight} /></Btn>
    } />
  </Marquee>;

  // What a phone shows one segment at a time, in the order a wide screen stacks
  // them; a section this room does not have is not offered (owner,
  // `2026-11-07`, design review call 3).
  const surveysShown = workspace.canSurvey && !closed;
  const sections: ConsoleSection[] = [
    ...(closed && report ? [{ id: "report" as const, label: "Report" }] : []),
    ...(!prepared ? [{ id: "questions" as const, label: "Questions", waiting: room.waiting }] : []),
    ...(surveysShown ? [{ id: "surveys" as const, label: "Surveys" }] : []),
    { id: "settings" as const, label: "Settings" },
  ];

  const status = prepared ? <Panel>
    <PanelHead><Lamp /><Chip>Upcoming</Chip><PanelTitle>{formatRoomStarts(
      nextSession ? nextSession.startsAt : room.startsAt,
      nextSession ? nextSession.startsTz : room.startsTz,
    ) ?? "Ready when you are"}</PanelTitle></PanelHead>
    {joinDetails}
  </Panel> : <Panel>
    <PanelHead lit={open}>
      {open ? (
        <OnAir>Live</OnAir>
      ) : (
        <>
          <Lamp />
          <Chip>Closed{room.closedOn ? ` · ${room.closedOn}` : ""}</Chip>
        </>
      )}
      <PanelTitle>{open ? "Taking questions" : "Not taking questions"}</PanelTitle>
    </PanelHead>
    {open ? <PanelSplit live
      left={joinDetails}
      right={
        <PanelPane className="meters">
          <Meter
            label="Active now"
            value={room.here}
          />
          <Meter label="Questions" value={room.questionCount} />
          <Meter label="Open for" value={openForValue(room.openFor)} />
          <Meter
            label="Joined"
            value={<>{room.joinedTotal ?? 0}{room.cap !== null && <small>of {room.cap.toLocaleString("en-US")}</small>}</>}
            fill={room.cap === null ? undefined : (room.joinedTotal ?? 0) / room.cap}
          />
        </PanelPane>
      }
    /> : <PanelPane>
      <Stack gap="var(--s-4)">
        <Cluster>
          <Btn variant="ghost" tap href={`/r/${room.code}`} target="_blank" rel="noopener noreferrer">Read the Q&A</Btn>
          <CopyLink url={code.url} />
        </Cluster>
        <PanelNote>The Q&A stays readable after the room closes. New questions, votes and survey answers are off.</PanelNote>
      </Stack>
    </PanelPane>}
  </Panel>;

  return (
    <Screen>
      <AutoRefresh />
      <Bar
        live={open}
        plan={workspace.plan}
        account={
          <Cluster>
            <WorkspaceOrganizationSwitcher organization={workspace.organization} canManage={workspace.canManage} canTokens={workspace.canTokens} canBilling={workspace.canBilling} invoicesEnabled={workspace.invoicesEnabled} />
            <UserButton />
          </Cluster>
        }
      />
      <Page><OpeningFeedback organization={workspace.organization}>
        <PageBack href="/rooms">All rooms</PageBack>
        <PageHead title={room.name}>
          <RoomActions room={room} canManage={canManage} canModerate={canModerate} presentation="console" repeating={repeating}
              revealing={surveys.some(survey => survey.kind !== "word_cloud" && survey.status === "live" && survey.resultsPublic)} />
        </PageHead>

        {/* Status and the schedule stay visible whichever phone section is selected. */}
        <ConsoleSections sections={sections} initial={view === "earlier" ? "questions" : undefined} before={<>
          {closed && canManage && <>
            {reminder && <Label>{CLOSING_REMINDER[reminder]}</Label>}
            <CloseEmailStatus code={room.code} sent={emailSent} configured={emailConfigured} canRetry={canRetryEmail} />
          </>}
          {(!closed || nextSession) && status}
          {nextSession && <NextSessionPanel key={`${room.id}:${room.status}:${room.closedAt}`}
            schedule={nextSession} closed={closed} code={room.code}
            name={room.name} url={code.url} organization={workspace.organization} canManage={canManage}
            limit={workspace.activeRoomLimit} fold={view === "earlier" || (open && (room.joinedTotal ?? 0) >= 3)} />}
        </>}>

          {closed && report && <div data-section="report"><RoomReport report={report} code={room.code} canSurvey={workspace.canSurvey} /></div>}

          {closed && !nextSession && status}

          {!prepared && <div data-section="questions"><Panel>
            <PanelHead>
              <PanelTitle>Questions</PanelTitle>
              {(room.moderated || room.waiting > 0) && (
                <Chip tone={room.waiting > 0 ? "live" : undefined}>
                  <Icon glyph={ShieldCheck} size={10} />{" "}
                  {room.waiting > 0 ? `${room.waiting} waiting` : room.moderation === "ai" ? "AI first" : "Moderated"}
                </Chip>
              )}
              {views.length > 1 && <Cluster push>
                <TabsNavigation label="Question view" wrap={views.length > 3}>
                  {views.map(mode => <TabLink key={mode} selected={view === mode} prefetch={false}
                    href={questionFeedHref(`/rooms/${room.code}`, { ...options, cursor: mode === view ? options.cursor : null }, mode)}>
                    {mode === "earlier" ? `Earlier (${earlier?.questionCount ?? 0})` : mode === "answered" ? `Answered (${room.answered})`
                      : mode === "audience" ? "Audience view" : canModerate ? ROOM_LABELS.moderate : "Questions"}
                  </TabLink>)}
                </TabsNavigation>
              </Cluster>}
            </PanelHead>
            {view !== "earlier" && aiReviewProgress && <RoomAiReview code={room.code} progress={aiReviewProgress} />}
            {view !== "earlier" && aiModerationPaused && <PanelPane><PanelNote>{canModerate
              ? "AI moderation is paused for today. New questions wait for you."
              : "AI moderation is paused for today. New questions wait for a moderator."}</PanelNote></PanelPane>}
            {showSendPanel && canManage && readyAnswers ? <SendAnswers key={room.code}
              code={room.code} name={room.name} counts={readyAnswers} /> : showSendPanel && <PanelPane divided>
              <PanelNote>{canManage
                ? "Sending answers by email isn’t available on this site."
                : MODERATOR_EMAIL}</PanelNote>
            </PanelPane>}
            {/* Keyed by what the list is, so a new view, sort or page starts with
                every row known rather than holding them all as arrivals. */}
            {view === "earlier" ? <EarlierQuestions page={earlier} zone={room.sessionTimeZone ?? "UTC"}
              moderate={canModerate ? { code: room.code, organization: workspace.organization,
                currentSessionId: open ? room.currentSessionId ?? null : null } : undefined} />
              : <ModeratedQuestions key={`${room.currentSessionId ?? ""}:${view}:${options.sort}:${options.cursor ?? ""}`}
              code={room.code} questions={questions} aiRejectedQuestions={aiRejectedQuestions}
              timing={open && timing && room.currentSessionId && discussion?.question_minutes ? {
                ...timing, minutes: discussion.question_minutes, sessionId: room.currentSessionId, organization: workspace.organization,
              } : undefined}
              emailConfigured={emailConfigured}
              {...(showEmailQueue && { answersByEmail: true })}
              aiRejectedCount={aiRejectedCount} roomRejectedCount={roomRejectedCount} snapshot={questionSnapshot} upNextId={upNextId} canModerate={canModerate} canBan={canBan} closed={closed}
              sort={options.sort} view={view} atEnd={!nextCursor} rankFrom={rankBefore(options.cursor)} />}
            <FeedPages base={`/rooms/${room.code}`} cursor={options.cursor}
              nextCursor={view === "earlier" ? earlier?.nextCursor ?? null : nextCursor} sort={options.sort} view={view} />
          </Panel></div>}

          {/* Closed rooms have one rendition in Report, with reveal controls.
              Reopening restores drafting and launching in the management panel. */}
          {surveysShown && <div data-section="surveys">{view === "audience"
            ? audienceSurveys(surveys, room.status, room.currentSessionId).map(survey => <SurveyPreview key={survey.id} survey={survey} />)
            : <SurveysPanel code={room.code} roomStatus={room.status} sessionId={room.currentSessionId} surveys={surveys} />}</div>}

          <div data-section="settings"><PanelDisclosure title={ROOM_LABELS.settings} hint={!canManage ? "Moderation and room details"
            : ["Name", "moderation", answersByEmail !== undefined && "answers by email", "description",
              discussion && "votes and time"].filter(Boolean).join(", ")}>
            {canManage && <PanelPane divided>{prepared
              ? <PreparedRoomEditor code={room.code} name={room.name} />
              : <RoomNameEditor code={room.code} name={room.name} />}</PanelPane>}
            <RoomModeration code={room.code} moderated={room.moderated} moderation={room.moderation}
              canManage={canManage} />
            {answersByEmail !== undefined && <RoomAnswersByEmail code={room.code} enabled={answersByEmail} canManage={canManage} />}
            <RoomDescription code={room.code} description={room.description} canManage={canManage} />
            {discussion && <RoomDiscussion settings={discussion} code={room.code}
              organization={workspace.organization} canManage={canManage} />}
          </PanelDisclosure></div>
        </ConsoleSections>

        <PageFoot>
          <Icon glyph={Trash} size={13} />{" "}
          {roomFoot(room, canManage, { automatic, repeating })}
        </PageFoot>
      </OpeningFeedback></Page>
    </Screen>
  );
}
