import { PublicNav } from "@/components/kit/PublicNav";
import { demoRoomCode } from "@/lib/demo-config";

export function SiteNav({ initialSignedIn }: { initialSignedIn: boolean }) {
  return <PublicNav demoCode={demoRoomCode()} initialSignedIn={initialSignedIn} />;
}
