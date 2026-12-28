import { takesRank, type FeedCursor, type FeedOptions, type PublicFeedView } from "./feed";
import type { ProjectorView, PublicRoom, Question, RoomView } from "./rooms";
import type { PublicSurvey, SharedSurvey } from "./surveys";
import { topPinId } from "./question-order";
import type { QuestionTimer, TimerVote } from "./question-timer";

type Cursor = Pick<FeedCursor, "bucket" | "pin" | "score" | "time" | "id">;
type SharedQuestion = Omit<Question, "mine" | "voted" | "participantId" | "moderationSource" | "status"> & {
  status: "approved" | "answered";
};
export type SharedFeedRow = { question: SharedQuestion; cursor: Cursor };
export type FeedKey = `${"active" | "answered"}:${FeedOptions["sort"]}`;
export type SharedRoomFeed = {
  timer?: QuestionTimer;
  room: PublicRoom;
  answeredCount: number;
  feeds: Partial<Record<FeedKey, SharedFeedRow[]>>;
  surveys: SharedSurvey[];
};
export type FeedRead = { readAt: number; ageMs?: number; feed: SharedRoomFeed };
export type AudienceRoomView = RoomView & {
  timerVote?: TimerVote | null;
  upNextId: string | null;
  readAt: number;
  mine: string[];
  voted: string[];
  openVoteCount: number;
  choices: Record<string, string[]>;
  clouds: string[];
  ownWaiting: { question: Question; cursor: Cursor; publishedAt?: number }[];
  waitingReadAt?: number;
};

export type ParticipantWaitingState = {
  timerVote?: TimerVote | null;
  readAt: number;
  /** Present together while voting is limited. */
  voted?: string[];
  openVoteCount?: number;
  banExpiresAt: string | null;
  nameBlockedUntil: string | null;
  /** null for a closed room. Missing IDs are no longer visible to this visitor. */
  questions: { id: string; status: Question["status"] }[] | null;
};

export const ROOM_PAGE_SIZE = 50;
export const ROOM_FEED_READ_AT = "x-room-snapshot-at";

function question(row: SharedFeedRow, mine = false, voted = false): Question {
  return { ...row.question, mine, voted, participantId: null };
}

function discloseSurvey(survey: SharedSurvey, choices: string[], answered: boolean): PublicSurvey {
  if (survey.kind === "word_cloud") return { ...survey, answered };
  // The wall passes an empty receipt. Audience cards use the visitor's choice
  // IDs before they can render a live aggregate or an answered state.
  const { disclosure } = survey;
  if (survey.status === "live" && choices.length === 0 && disclosure.state === "visible") {
    return { ...survey, disclosure: { state: "withheld" }, mine: choices };
  }
  return { ...survey, mine: choices };
}

export function wallFromFeed(feed: SharedRoomFeed, readAt?: number): ProjectorView {
  const surveys = feed.surveys.map(survey => discloseSurvey(survey, [], false));
  const active = feed.feeds["active:top"] ?? [];
  const questions = [...active, ...(feed.feeds["answered:top"] ?? [])]
    .slice(0, surveys.length ? 5 : 8).map(row => question(row));
  return { room: feed.room, questions, upNextId: nextPin(feed), survey: surveys[0] ?? null, surveys,
    ...(feed.timer && readAt !== undefined ? { timer: { ...feed.timer, readAt } } : {}) };
}

function nextPin(feed: SharedRoomFeed) {
  return topPinId(feed.feeds["active:top"]?.find(row => row.question.id !== feed.timer?.questionId)?.question);
}

/** Match question_feed's keyset ordering, including the private rows which
 * consume slots on Live. Both sides carry SQL's original cursor tuple. */
function compareRows(a: Cursor, b: Cursor, sort: FeedOptions["sort"]) {
  return (sort === "top" ? a.bucket - b.bucket || a.pin - b.pin || a.score - b.score : 0)
    || Number(a.time) - Number(b.time) || a.id.localeCompare(b.id);
}

export function mergeRoomFeed(current: AudienceRoomView, next: FeedRead, options: FeedOptions, view: PublicFeedView): AudienceRoomView {
  // In particular, a vote can decrease and a host can take a row down. Keep
  // authoritative action receipts by ordering snapshots, never by max(count).
  if (next.readAt <= current.readAt || next.feed.room.code !== current.room.code) return current;
  const { room, feeds, answeredCount } = next.feed;
  if (current.banned) return { ...current, room, readAt: next.readAt };
  const surveys = next.feed.surveys.map(survey =>
    discloseSurvey(survey, current.choices[survey.id] ?? [], current.clouds.includes(survey.id)));
  const timer = next.feed.timer && { ...next.feed.timer, readAt: next.readAt + (next.ageMs ?? 0) };
  const updated = { ...current, readAt: next.readAt, room, upNextId: nextPin(next.feed), surveys, answeredCount,
    timer, timerVote: timer && current.timerVote?.roundId === timer.roundId ? current.timerVote : null,
    survey: surveys[0] ?? null };
  if (options.cursor) return updated;

  const mine = new Set(current.mine);
  const voted = new Set(current.voted);
  const key: FeedKey = `${view === "audience" ? "active" : "answered"}:${options.sort}`;
  const rows = (feeds[key] ?? []).map(row => ({
    question: question(row, mine.has(row.question.id), voted.has(row.question.id)),
    cursor: row.cursor,
  }));
  const visible = new Set(Object.values(feeds).flatMap(rows => rows.map(row => row.question.id)));
  const ownWaiting = current.ownWaiting.filter(row =>
    !visible.has(row.question.id) && (row.publishedAt === undefined || row.publishedAt > next.readAt));
  if (view === "audience" && room.status !== "prepared" && ownWaiting.length) {
    rows.push(...ownWaiting);
    rows.sort((a, b) => compareRows(a.cursor, b.cursor, options.sort));
  }
  const questions = rows.slice(0, ROOM_PAGE_SIZE).map(row => row.question);
  const nextCursor = rows.length > ROOM_PAGE_SIZE ? JSON.stringify({
    ...rows[ROOM_PAGE_SIZE - 1].cursor, view, ranked: questions.filter(row => takesRank(row.status)).length,
  }) : null;
  return { ...updated, questions, ownWaiting, nextCursor };
}

export function mergeWaitingState(current: AudienceRoomView, state: ParticipantWaitingState, sort: FeedOptions["sort"]): AudienceRoomView {
  if (state.readAt <= Math.max(current.readAt, current.waitingReadAt ?? 0)) return current;
  const { banExpiresAt, nameBlockedUntil } = state;
  const updated = { ...current, waitingReadAt: state.readAt, banExpiresAt, banned: !!banExpiresAt,
    nameBlockedUntil, visitorName: nameBlockedUntil ? null : current.visitorName };
  if (banExpiresAt || !state.questions || current.room.status !== "open") return { ...updated, waitingOnModeration: 0 };

  const statuses = new Map(state.questions.map(question => [question.id, question.status]));
  const voted = state.voted && new Set(state.voted);
  const withVote = (q: Question) => voted ? { ...q, voted: voted.has(q.id) } : q;
  const ownWaiting = current.ownWaiting.flatMap(row => {
    const status = statuses.get(row.question.id);
    if (!status || status === "answered") return [];
    if (status === row.question.status) return [{ ...row, question: withVote(row.question) }];
    const question: Question = {
      ...withVote(row.question), status,
      moderationSource: status === "hidden" ? "ai" : undefined,
      byName: nameBlockedUntil ? null : row.question.byName,
    };
    const cursor = sort === "recent" ? row.cursor : { ...row.cursor,
      bucket: status === "pending" ? 0 : status === "approved" ? 1 : 2,
      time: status === "pending" ? `-${row.cursor.time.replace(/^-/, "")}` : row.cursor.time.replace(/^-/, ""),
    };
    // The moderation receipt can arrive before the published row's CDN
    // generation. Keep the approved row until the shared feed can take over.
    return [{ question, cursor, publishedAt: status === "approved" ? state.readAt : undefined }];
  });
  const oldPrivate = new Set(current.ownWaiting.map(row => row.question.id));
  const updatedPrivate = new Map(ownWaiting.map(row => [row.question.id, row.question]));
  const questions = current.questions.flatMap(question => {
    if (!oldPrivate.has(question.id)) return [withVote(question)];
    const row = updatedPrivate.get(question.id);
    return row ? [row] : [];
  });
  return { ...updated, questions, ownWaiting,
    timerVote: state.timerVote === undefined ? current.timerVote : state.timerVote,
    voted: state.voted ?? current.voted, openVoteCount: state.openVoteCount ?? current.openVoteCount,
    waitingOnModeration: state.questions.filter(question => question.status === "pending").length };
}
