import { takesRank, type FeedCursor, type FeedOptions, type PublicFeedView } from "./feed";
import type { ProjectorView, PublicRoom, Question, RoomView } from "./rooms";
import type { PublicSurvey, SharedSurvey } from "./surveys";
import { topPinId } from "./question-order";

type Cursor = Pick<FeedCursor, "bucket" | "pin" | "score" | "time" | "id">;
type SharedQuestion = Omit<Question, "mine" | "voted" | "participantId" | "moderationSource" | "status"> & {
  status: "approved" | "answered";
};
export type SharedFeedRow = { question: SharedQuestion; cursor: Cursor };
export type FeedKey = `${"active" | "answered"}:${FeedOptions["sort"]}`;
export type SharedRoomFeed = {
  room: PublicRoom;
  answeredCount: number;
  feeds: Partial<Record<FeedKey, SharedFeedRow[]>>;
  surveys: SharedSurvey[];
};
export type FeedRead = { readAt: number; feed: SharedRoomFeed };
export type AudienceRoomView = RoomView & {
  upNextId: string | null;
  readAt: number;
  mine: string[];
  voted: string[];
  choices: Record<string, string[]>;
  clouds: string[];
  ownWaiting: { question: Question; cursor: Cursor; publishedAt?: number }[];
  waitingReadAt?: number;
};

export type ParticipantWaitingState = {
  readAt: number;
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

export function wallFromFeed(feed: SharedRoomFeed): ProjectorView {
  const surveys = feed.surveys.map(survey => discloseSurvey(survey, [], false));
  const active = feed.feeds["active:top"] ?? [];
  const questions = [...active, ...(feed.feeds["answered:top"] ?? [])]
    .slice(0, surveys.length ? 5 : 8).map(row => question(row));
  return { room: feed.room, questions, upNextId: topPinId(active[0]?.question), survey: surveys[0] ?? null, surveys };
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
  const upNextId = topPinId(feeds["active:top"]?.[0]?.question);
  const updated = { ...current, readAt: next.readAt, room, upNextId, surveys, answeredCount, survey: surveys[0] ?? null };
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
  const ownWaiting = current.ownWaiting.flatMap(row => {
    const status = statuses.get(row.question.id);
    if (!status || status === "answered") return [];
    if (status === row.question.status) return [row];
    const question: Question = {
      ...row.question, status,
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
    if (!oldPrivate.has(question.id)) return [question];
    const row = updatedPrivate.get(question.id);
    return row ? [row] : [];
  });
  return { ...updated, questions, ownWaiting,
    waitingOnModeration: state.questions.filter(question => question.status === "pending").length };
}
