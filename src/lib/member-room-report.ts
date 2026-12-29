import "server-only";
import { requireWorkspaceAccess, type Caller } from "./authz";
import { db } from "./db";
import { MAX_SURVEYS_PER_SESSION } from "./limits";
import { roomReport, type RoomReport } from "./room-report";
import type { resolveRoom } from "./rooms";

const sessionReport = roomReport.refine(report => report.surveys.length <= MAX_SURVEYS_PER_SESSION
  && report.surveys.every(survey => survey.status !== "draft"));

/** A closed console reports on the session that just ended. */
export async function roomReportForRoom(
  resolved: NonNullable<Awaited<ReturnType<typeof resolveRoom>>>,
  caller: Caller,
): Promise<RoomReport> {
  requireWorkspaceAccess(resolved.workspace, caller, "room:read");
  const { data, error } = await db().rpc("room_session_report", {
    p_workspace_id: resolved.workspace.id, p_room_id: resolved.room.id,
  });
  if (error) throw error;
  return sessionReport.parse(data);
}
