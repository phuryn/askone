import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Btn, Lander, LanderFine, LanderHero, LanderLede, LanderTitle } from "@/components/kit";
import { CodeField } from "@/components/kit/RoomShell";
import { ProductShot } from "@/components/screens/ProductShot";
import { PublicLayout } from "@/components/screens/PublicLayout";
import { normalizeJoinCode } from "@/lib/join-code";
import { SAMPLE_ROOM } from "@/lib/shot-samples";

const title = "Join a session";
const lede = "Enter the code from the screen at the front of the room, or from your invite.";

export const metadata: Metadata = {
  title,
  description: lede,
  alternates: { canonical: "/join" },
};

/** What the person typed never reaches a page address: Clarity receives addresses, and
 *  the privacy policy says it masks the text you enter (round 81 #2). Both destinations
 *  carry a fixed query because Netlify completes a bare redirect target with the incoming
 *  query, which would put `?code=<whatever was pasted>` on the room (round 82 #1; measured
 *  on production, `docs/work/growth/STATUS.md`). A refused entry costs a retype. */
const JOINED_QUERY = "?joined=1";
const INVALID_PATH = "/join?invalid=1";

export default async function JoinPage({ searchParams }: {
  searchParams: Promise<{ code?: string | string[]; invalid?: string | string[] }>;
}) {
  const { code, invalid } = await searchParams;
  const input = Array.isArray(code) ? code[0] : code;
  if (input !== undefined) {
    const normalized = normalizeJoinCode(input);
    redirect(normalized ? `/r/${normalized}${JOINED_QUERY}` : INVALID_PATH);
  }

  return <PublicLayout>
    <main>
      <Lander>
        <LanderHero>
          <div>
            <LanderTitle>{title}</LanderTitle>
            <LanderLede>{lede}</LanderLede>
            {/* A native submission loads a fresh document for the Clerk-free room, even without JS. */}
            <form method="get" action="/join">
              <CodeField id="room-code" name="code" label="Room code"
                hint="Six letters and numbers. Lower case and spaces are fine."
                error={invalid === undefined ? undefined : `A code has six characters, like ${SAMPLE_ROOM.code}. Check the screen or your invite.`}>
                <Btn variant="primary" type="submit" tap>Join</Btn>
              </CodeField>
            </form>
            <LanderFine>No account or app needed. You can also scan the QR code, or open the link your host shared.</LanderFine>
          </div>
          <ProductShot scene="join-code" caption="The code is on the screen at the front of the room, beside the QR code." />
        </LanderHero>
      </Lander>
    </main>
  </PublicLayout>;
}
