import "server-only";
import { z } from "zod";
import { requireWorkspaceAccess, type Caller } from "./authz";
import { db } from "./db";
import { MAX_SURVEYS_PER_ROOM } from "./limits";
import type { resolveRoom } from "./rooms";
import { memberSurvey, surveyResults, type Survey } from "./surveys";

type ResolvedRoom = NonNullable<Awaited<ReturnType<typeof resolveRoom>>>;

/** The open and prepared console reads all its surveys in one snapshot. The
 * closed console gets the same survey shape from its single Report read. */
export async function listSurveys(resolved: ResolvedRoom, caller: Caller): Promise<Survey[]> {
  requireWorkspaceAccess(resolved.workspace, caller, "survey:manage");
  const { data, error } = await db().rpc("room_surveys", { p_room_id: resolved.room.id });
  if (error) throw error;
  return z.object({ surveys: z.array(memberSurvey).max(MAX_SURVEYS_PER_ROOM) }).parse(data).surveys;
}

/** Export aggregate read: a forged survey ID is always bound to the authorized
 * room, even when that survey belongs to another room of the same workspace. */
export async function surveyResultsForRoom(resolved: ResolvedRoom, caller: Caller, surveyId: string) {
  requireWorkspaceAccess(resolved.workspace, caller, "room:manage");
  const { data, error } = await db().rpc("survey_results", {
    p_room_id: resolved.room.id, p_survey_id: z.uuid().parse(surveyId),
  });
  if (error) throw error;
  return surveyResults.parse(data);
}
