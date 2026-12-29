import "server-only";
import { rateLimit } from "./rate-limit";

// One charge per verified host command, including a tool that starts a room
// and returns its controls link. Meet and Slides share the same Google actor.
export function anonymousHostLimit(workspaceId: string, userHash: string, surface: "room" | "moderate" = "room") {
  return rateLimit(workspaceId, `zoom:${userHash}`, surface, surface === "moderate" ? 120 : 30);
}
