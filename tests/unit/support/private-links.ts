// Same 32-byte encoding as host, Keep and Stop, without a usable credential.
const ticket = Buffer.alloc(32, 127).toString("base64url");
export const privateLinks = [
  ticket, `/h/${ticket}`, `/k/${ticket}`, `https://x@askone.org/h/${ticket}`,
  `https://askone.org/./h/${ticket}`, `/a/../k/${ticket}`, `//h/${ticket}`,
  `/%68/${ticket}`, `https://alias.test/k/${ticket}`, `/api/%61nswer-stop/${ticket}`,
  `/api/answer-stop/${ticket}`, `%2Fk%2F%66${ticket.slice(1)}`,
];
