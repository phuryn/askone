import type { ReactNode } from "react";
import { Screen } from "@/components/kit";
import { demoRoomCode } from "@/lib/demo-config";
import { readPublicSignedIn } from "@/lib/public-signed-in-request";
import { SiteNav } from "./SiteNav";

/** The public reading and integration pages share the landing's bar and footer. */
export async function PublicLayout({ children }: { children: ReactNode }) {
  const initialSignedIn = await readPublicSignedIn();
  return (
    <Screen publicFooter={{ demoCode: demoRoomCode() }}>
      <div className="site-bar">
        <SiteNav initialSignedIn={initialSignedIn} />
      </div>
      {children}
    </Screen>
  );
}
