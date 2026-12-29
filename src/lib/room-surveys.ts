import "server-only";
import { z } from "zod";
import { db } from "./db";
import { memberSurvey } from "./surveys";

const roomSurveys = z.object({ surveys: z.array(memberSurvey) });

/** Call only after authorizing the room on the caller's own surface.
 * The room-wide list includes earlier launches as well as today's allowance. */
export async function readRoomSurveys(roomId: string) {
  const { data, error } = await db().rpc("room_surveys", { p_room_id: roomId });
  if (error) throw error;
  return roomSurveys.parse(data).surveys;
}
