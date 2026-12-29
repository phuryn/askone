import { createHmac, randomBytes, randomUUID } from "node:crypto";

const key = randomBytes(32);
export const signingSecret = "whsec_" + key.toString("base64");

// Sign the wire format independently of Clerk's verification library.
export function signed(type: string, data: unknown, age = 0) {
  const id = "msg_" + randomUUID();
  const timestamp = Math.floor(Date.now() / 1000) - age;
  const body = JSON.stringify({ object: "event", type, data }, null, 2);
  const signature = createHmac("sha256", key).update([id, timestamp, body].join(".")).digest("base64");
  return new Request("https://example.test/api/webhooks/clerk", {
    method: "POST", body, headers: {
      "content-type": "application/json", "svix-id": id, "svix-timestamp": String(timestamp),
      "svix-signature": "v1," + signature,
    },
  });
}
