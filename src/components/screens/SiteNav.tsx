import { PublicNav } from "@/components/kit/PublicNav";
import { demoRoomCode } from "@/lib/demo-config";

/** Public chrome. Its page owns the verified session read. */
export function SiteNav({ signedIn }: { signedIn: boolean }) {
  return <PublicNav signedIn={signedIn} demoCode={demoRoomCode()} />;
}
