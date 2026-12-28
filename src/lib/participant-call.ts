import type { ActionResult } from "@/app/actions";
import { questionFeedHref, type FeedOptions, type PublicFeedView } from "./feed";
import type { AudienceRoomView, ParticipantWaitingState } from "./room-feed";
import { UNREACHABLE } from "./action-call";
import type { RoomOfferVariant } from "./room-offer";

type FeedSelection = FeedOptions & { view: PublicFeedView };
export type ParticipantResult = ActionResult & { state?: AudienceRoomView | null };
function pathFor(code: string, embed: boolean) {
  return `${embed ? "/embed" : ""}/r/${code}/participate`;
}
async function call(code: string, body: object, embed = false): Promise<ParticipantResult> {
  const response = await fetch(pathFor(code, embed), { method: "POST", credentials: "same-origin",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  if (response.status >= 400 && response.status < 500 && response.status !== 408) {
    // A known refusal (including a text response from the edge) did not
    // commit a write. A damaged refusal body need not trigger recovery.
    return await response.json().catch(() => ({ error: UNREACHABLE })) as ParticipantResult;
  }
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) throw new Error("unconfirmed");
  return await response.json() as ParticipantResult;
}
export const askQuestion = (code: string, text: string, requestId: string, feed: FeedSelection, embed: boolean, offer?: RoomOfferVariant) =>
  call(code, { action: "ask", text, requestId, feed, offer }, embed);
export const setVote = (code: string, questionId: string, voted: boolean, feed: FeedSelection, embed: boolean, offer?: RoomOfferVariant) =>
  call(code, { action: "vote", questionId, voted, feed, offer }, embed);
export const setTimerVote = (code: string, questionId: string, roundId: string, keepGoing: boolean, feed: FeedSelection, embed: boolean, offer?: RoomOfferVariant) =>
  call(code, { action: "timerVote", questionId, roundId, keepGoing, feed, offer }, embed);
export const setDisplayName = (code: string, name: string, feed: FeedSelection, embed: boolean, offer?: RoomOfferVariant) =>
  call(code, { action: "name", name, feed, offer }, embed);
export const answerSurvey = (code: string, surveyId: string, optionIds: string[], feed: FeedSelection, embed: boolean, offer?: RoomOfferVariant) =>
  call(code, { action: "answer", surveyId, optionIds, feed, offer }, embed);
export const answerWordCloud = (code: string, surveyId: string, text: string, feed: FeedSelection, embed: boolean, offer?: RoomOfferVariant) =>
  call(code, { action: "word_cloud", surveyId, text, feed, offer }, embed);
export async function readParticipantRoom(code: string, feed: FeedSelection, embed: boolean, signal: AbortSignal): Promise<ParticipantResult> {
  const response = await fetch(questionFeedHref(pathFor(code, embed), feed, feed.view), { credentials: "same-origin", signal });
  if (!response.ok) throw new Error("unconfirmed");
  return await response.json() as ParticipantResult;
}
export async function readParticipantWaiting(code: string, embed: boolean, signal: AbortSignal): Promise<ParticipantWaitingState | null> {
  const response = await fetch(`${pathFor(code, embed)}?waiting=1`, { credentials: "same-origin", signal });
  if (!response.ok) return null;
  const result: { state: ParticipantWaitingState } = await response.json();
  return result.state;
}

/** The web room's cookie bootstrap, on the same route as every other
 *  participant action. It was a Server Action, and a Server Action that sets a
 *  cookie re-renders the page on the server — a second full render of the room
 *  on every first visit, just after hydration (`2026-09-25`). */
export async function prepareParticipation(code: string): Promise<boolean> {
  const result = await call(code, { action: "prepare" });
  if ("error" in result) throw new Error(result.error);
  return true;
}

export type FollowState = "hidden" | "available" | "following";

/** Never include this response in the public feed, its cache or an embed. */
export async function readFollowing(code: string, signal: AbortSignal): Promise<FollowState> {
  const response = await fetch(`/r/${code}/following`, { credentials: "same-origin", cache: "no-store", signal });
  if (response.status === 404) return "hidden";
  if (!response.ok) throw new Error("unconfirmed");
  const { state } = await response.json();
  if (state !== "hidden" && state !== "available" && state !== "following") throw new Error("unconfirmed");
  return state;
}

export async function stopFollowing(code: string) {
  const response = await fetch(`/r/${code}/following`, {
    method: "POST", credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(15_000),
  });
  if (response.status !== 204) throw new Error("unconfirmed");
}

export async function prepareEmbedParticipation(): Promise<boolean> {
  for (const suffix of ["", "?check=1"]) {
    const response = await fetch(`/embed/visitor${suffix}`, { method: "POST", credentials: "same-origin" });
    if (!response.ok) throw new Error("Could not check cookies. Reload to try again.");
    const result = await response.json();
    if (suffix) return result.ready === true;
  }
  return false;
}
