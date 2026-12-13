import { PublicNav } from "@/components/kit/PublicNav";
import { demoRoomCode } from "@/lib/demo-config";

export function SiteNav() {
  return <PublicNav demoCode={demoRoomCode()} />;
}
