import { verifyWebhook } from "@clerk/nextjs/webhooks";
import { NextRequest } from "next/server";
import { erase, removeEmptyOrganization } from "@/lib/clerk-deletion";
import { env } from "@/lib/env";

const reply = (status: number) => new Response(null, { status });
const orgId = /^org_[a-zA-Z0-9_-]+$/;
const userId = /^user_[a-zA-Z0-9_-]+$/;

// Bound this public POST even without Content-Length. Preserve the signed
// bytes for Clerk. No JSON parsing, Clerk lookup or database call before verification.
async function verified(request: Request, signingSecret: string) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("missing_body");
  let size = 0;
  const chunks: Uint8Array[] = [];
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > 256 * 1024) {
      await reader.cancel();
      throw new Error("body_too_large");
    }
    chunks.push(chunk.value);
  }
  return verifyWebhook(new NextRequest(request.url, {
    method: "POST", headers: request.headers, body: Buffer.concat(chunks),
  }), { signingSecret });
}

export async function POST(request: Request) {
  const secret = env().CLERK_WEBHOOK_SIGNING_SECRET;
  if (!secret) {
    console.error("Clerk webhook disabled: CLERK_WEBHOOK_SIGNING_SECRET is unset");
    return reply(503);
  }
  let event;
  try {
    event = await verified(request, secret);
  } catch {
    return reply(400);
  }

  try {
    switch (event.type) {
      case "organization.deleted": {
        const id = event.data?.id;
        if (typeof id !== "string" || !orgId.test(id) || event.data.deleted !== true) return reply(400);
        await erase({ p_clerk_org_id: id });
        break;
      }
      case "user.deleted": {
        const id = event.data?.id;
        if (typeof id !== "string" || !userId.test(id) || event.data.deleted !== true) return reply(400);
        await erase({ p_clerk_user_id: id });
        break;
      }
      case "organizationMembership.deleted": {
        const id = event.data?.organization?.id;
        if (typeof id !== "string" || !orgId.test(id)) return reply(400);
        await removeEmptyOrganization(id);
        break;
      }
    }
    return reply(204);
  } catch {
    // Never log a provider error, event body, signature or user identity.
    console.error(JSON.stringify({ event: "clerk_deletion_retry", type: event.type }));
    return reply(503);
  }
}
