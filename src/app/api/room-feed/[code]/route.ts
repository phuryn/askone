import { roomFeedResponse } from "@/lib/room-feed-response";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  return roomFeedResponse(request, (await params).code, "audience");
}
