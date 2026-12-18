/** Control names shared by the console and the guides that point into it. */
export const ROOM_LABELS = {
  newRoom: "New room",
  settings: "Room settings",
  moderate: "Moderate",
} as const;

export const ANSWER_EMAIL = {
  setting: "Answers by email",
  waiting: "Wants an email answer",
  send: "Send answers by email",
  follow: "Follow by email",
  confirm: "Confirm following",
  stopRoom: "Stop following in this room",
  stopAll: "Stop all answer emails",
} as const;

export const FOLLOW_PRIVACY = "Following is private. The host, moderators and the organization never see your email or your account.";
export function followAuthSubtitle(step: "signing up" | "signing in") {
  return `After ${step}, review your email address and confirm following. ${FOLLOW_PRIVACY}`;
}
export const FOLLOW_DELIVERY = "We’ll email you the host’s written answers when they send them.";
const ALREADY_EMAILED = "AskOne skips answers it has recorded as sent.";
export const FOLLOW_BATCH = `One email can hold several answers. ${ALREADY_EMAILED}`;
export const HOST_PRIVACY = "You never see followers’ emails.";
const HOST_SEND = `In Moderate, choose ${ANSWER_EMAIL.send}.`;
const WRITE_ANSWER = "Use Comment to write a public answer. Mark answered alone sends nothing.";
export const HOST_INSTRUCTIONS = `To send your public comments, choose ${ANSWER_EMAIL.send} in Moderate. ${HOST_PRIVACY}`;
export const HOST_MODERATE = `${WRITE_ANSWER} ${HOST_SEND} ${ALREADY_EMAILED} ${HOST_PRIVACY}`;
export const MODERATOR_EMAIL = `${WRITE_ANSWER} An admin sends written answers by email. ${HOST_PRIVACY}`;

export const CLOSING_REMINDER = {
  sent: "We emailed you a reminder to send answers.",
  unsent: "Your reminder to send answers wasn’t emailed.",
} as const;

export const CLOSE_COPY = {
  sent: "The host’s CSV copy of the Q&A was emailed.",
  onlyCloser: "Only the host who closed the room can retry emailing their CSV copy of the Q&A.",
  unavailable: "This room has no CSV copy of the Q&A for the host.",
  limited: (seconds: number) => `Please wait ${seconds} seconds before retrying your CSV copy.`,
  sending: "Your CSV copy is already being emailed.",
  expired: "The retry window for your CSV copy has ended. Export the Q&A to avoid sending a possible duplicate.",
  verify: "Add and verify a primary email in your account, then retry emailing your CSV copy.",
  updated: "The Q&A changed before we could email your CSV copy. Retry to get the latest copy.",
  changed: "The email address, sender, or message changed after the first attempt. Export the Q&A to avoid emailing your CSV copy twice.",
  cannotRetry: "Your CSV copy was already emailed, is being sent, or is outside its retry window.",
  unconfirmed: "Could not confirm delivery of your CSV copy. Retry within 23 hours of the first attempt, or export the Q&A.",
  failed: "The room is closed. We couldn’t prepare your CSV copy for email. Retry here or export the Q&A.",
} as const;
