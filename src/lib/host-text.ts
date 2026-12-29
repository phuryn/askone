import "server-only";
import { z } from "zod";
import { env } from "./env";
import { HOST_LINK_ERROR, STOP_LINK_ERROR, questionAnswer, roomName, surveyInput } from "./validation";

// Host, Keep and Stop all use 32 bytes encoded as 43 base64url characters.
// Check the bare value independently of the link's host or formatting.
const ticket = /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/;

function privateLinkError(text: string | null) {
  if (!text) return;
  // Decode ASCII escapes independently so a stray % cannot hide another path.
  const decoded = text.replace(/%([0-7][\da-f])/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\/g, "/").replace(/\/+/g, "/");
  // Collapse dot segments within each path without interpreting the rest of the prose.
  const normalized = decoded.includes("/.") ? decoded.replace(/\/[^\s?#]*/g, path => new URL(path, "https://example.invalid").pathname) : decoded;
  if (/\/api\/answer-stop\//i.test(normalized)) return STOP_LINK_ERROR;
  if (ticket.test(text) || ticket.test(decoded) || /\/[hk]\/[a-z0-9_-]{43}/i.test(normalized)) return HOST_LINK_ERROR;
  // Keep the existing refusal for shortened AskOne links and pasted paths.
  // Other sites can have ordinary /h/guide pages. A mention of "/h/" is fine.
  if (!/\/[hk]\/[a-z0-9_-]/i.test(normalized)) return;
  const host = new URL(env().APP_URL).hostname.replace(/[.*+?^\$\{\}()|[\]\\]/g, "\\$&");
  const path = new RegExp(
    "(?<![\\p{L}\\p{N}_./%-])(?:(?:https?:/|/)?(?:www\\.)?(?:askone\\.org|" + host + ")\\.?(?::[0-9]+)?)?/[hk]/[a-z0-9_-]",
    "iu",
  );
  if (path.test(normalized)) return HOST_LINK_ERROR;
}

function checkText(text: string | null, ctx: z.RefinementCtx) {
  const message = privateLinkError(text);
  if (message) ctx.addIssue({ code: "custom", message });
}

export const publicHostText = z.string().nullable().superRefine(checkText);
export const hostRoomName = roomName.superRefine(checkText);
export const hostQuestionAnswer = questionAnswer.pipe(publicHostText);
export const hostSurveyInput = surveyInput.superRefine((draft, ctx) => {
  checkText(draft.question, ctx);
  if (draft.kind === "choice") for (const option of draft.options) checkText(option, ctx);
  if (draft.kind === "rating") {
    checkText(draft.ratingMinLabel, ctx);
    checkText(draft.ratingMaxLabel, ctx);
  }
});
