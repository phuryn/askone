import { headers } from "next/headers";
import { Btn, Cluster, Empty, EmptyBody, EmptyFine, EmptyTitle, Screen, Stack } from "@/components/kit";
import { EMBED_HEADER } from "@/lib/embed-policy";

/** The app's root not-found. For a room link it means a code nobody holds or a room
 *  already deleted: public room resolution opens a closed room and says it is closed
 *  (`005`, `2026-08-27`; `tests/e2e/public-room.spec.ts`). It also answers any other
 *  unknown path and a member console the caller may not open, which is why it names
 *  no retention period (round 53: deadlines differ by room kind, by close date and for
 *  the demo). Until L63 its fine print said a code stops working when the host closes
 *  the room, which sent a visitor with a mistyped code away instead of back to the screen. */
export default async function NotFound() {
  return <NotFoundView retry={(await headers()).get(EMBED_HEADER) !== "embed"} />;
}

/** No retry on the meeting-embed surface: inside a Meet or Zoom panel `/join` refuses to be
 *  framed (round 81 #3). An unframed second-screen panel loses the retry too (round 82 #2, Low). */
export function NotFoundView({ retry }: { retry: boolean }) {
  return (
    <Screen>
      <Empty center>
        <EmptyTitle small>This room isn&rsquo;t open.</EmptyTitle>
        <Stack>
          <EmptyBody small>
            Check the code on the screen at the front of the room — six characters, no spaces.
          </EmptyBody>
          {retry && <Cluster><Btn variant="ghost" tap fullLoad href="/join">Enter another code</Btn></Cluster>}
        </Stack>
        <EmptyFine>A closed room&rsquo;s link keeps working until the room is deleted.</EmptyFine>
      </Empty>
    </Screen>
  );
}
