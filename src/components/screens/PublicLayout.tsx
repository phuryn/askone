import type { ReactNode } from "react";
import { Screen } from "@/components/kit";
import { currentCaller } from "@/lib/session";
import { demoRoomCode } from "@/lib/demo-config";
import { SiteNav } from "./SiteNav";

/** The frame of the public reading and integration pages: the
 *  landing's bar over the page's content, with `Screen`'s shared
 *  footer below. The one `auth()` call lives in this frame, so the pages can
 *  keep their content synchronous. `auth()` verifies the session without a
 *  network call, and Clerk's middleware already runs on these routes. */
export async function PublicLayout({ children }: { children: ReactNode }) {
  const caller = await currentCaller();
  return (
    <Screen publicFooter={{ demoCode: demoRoomCode() }}>
      <div className="site-bar">
        <SiteNav signedIn={!!caller} />
      </div>
      {children}
    </Screen>
  );
}
