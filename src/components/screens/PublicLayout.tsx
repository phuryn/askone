import type { ReactNode } from "react";
import { Screen } from "@/components/kit";
import { demoRoomCode } from "@/lib/demo-config";
import { SiteNav } from "./SiteNav";

/** The public reading and integration pages share the landing's bar and footer. */
export function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <Screen publicFooter={{ demoCode: demoRoomCode() }}>
      <div className="site-bar">
        <SiteNav />
      </div>
      {children}
    </Screen>
  );
}
