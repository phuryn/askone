import "server-only";
import { z } from "zod";
import { env } from "./env";
import { HOST_LINK_ERROR, STOP_LINK_ERROR, preparedRoomInput, questionAnswer, roomName, surveyInput } from "./validation";

/** Run after visible-text cleanup, at the server's audience-facing writes. */
function hasNoPrivateLink(text: string | null): boolean {
  if (!text || !/\/[hk]\//i.test(text)) return true;
  const configuredHost = new URL(env().APP_URL).hostname.replace(/[.*+?^\$\{\}()|[\]\\]/g, "\\$&");
  // askone.org, and whatever host this deployment serves (development and self-hosted ones included).
  const hosts = "askone\\.org|" + configuredHost;
  // www.askone.org redirects to askone.org with the path kept (checked 2026-12-12).
  const privateLink = new RegExp(
    "(?<![\\p{L}\\p{N}_@./%\\\\-])(?:https?://|//)?(?:www\\.)?(?:" + hosts + ")\\.?(?::[0-9]+)?/[hk]/",
    "iu",
  );
  return !privateLink.test(text);
}

// Include relative URLs, alternate deployment aliases and pasted paths.
const hasNoStopLink = (text: string | null) => !text || !/\/api\/answer-stop\//i.test(text);
export const publicHostText = z.string().nullable().refine(hasNoStopLink, STOP_LINK_ERROR).refine(hasNoPrivateLink, HOST_LINK_ERROR);

export const hostRoomName = roomName.refine(hasNoStopLink, STOP_LINK_ERROR).refine(hasNoPrivateLink, HOST_LINK_ERROR);
export const hostPreparedRoomInput = preparedRoomInput.extend({ name: hostRoomName });
export const hostQuestionAnswer = questionAnswer.pipe(publicHostText);
function fields(draft: z.infer<typeof surveyInput>) {
  const text = [draft.question];
  if (draft.kind === "choice") text.push(...draft.options);
  if (draft.kind === "rating") text.push(draft.ratingMinLabel, draft.ratingMaxLabel);
  return text;
}
export const hostSurveyInput = surveyInput
  .refine(draft => fields(draft).every(hasNoStopLink), STOP_LINK_ERROR)
  .refine(draft => fields(draft).every(hasNoPrivateLink), HOST_LINK_ERROR);
