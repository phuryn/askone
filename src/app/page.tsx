import { demoRoomCode } from "@/lib/demo-config";
import type { Metadata } from "next";
import { Landing } from "@/components/screens/Landing";
import { HOME_TITLE, PITCH } from "@/lib/metadata";
import { readPublicSignedIn } from "@/lib/public-signed-in-request";
import { requestOrigin } from "@/lib/request";
import { siteUrl } from "@/lib/site-url";
import { homeStructuredData, jsonLd } from "@/lib/structured-data";

/** The title stands alone here: "Home — AskOne" would waste the one line a
 *  search result gives us on the word "Home". */
export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  description: PITCH,
  alternates: { canonical: "/" },
};

/** The public landing page renders per request for its origin, theme and CSP. */
export const dynamic = "force-dynamic";

export default async function Home() {
  const initialSignedIn = await readPublicSignedIn();
  const code = demoRoomCode();
  const demo = code ? { code, url: `${requestOrigin()}/r/${code}` } : undefined;
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(homeStructuredData(siteUrl())) }} />
      <Landing demo={demo} initialSignedIn={initialSignedIn} />
    </>
  );
}
