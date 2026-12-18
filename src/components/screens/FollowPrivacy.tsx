import { MonoAction, PanelNote } from "@/components/kit";
import { FOLLOW_PRIVACY } from "@/lib/room-copy";

export function AnswerGuideLink({ picture = false }: { picture?: boolean }) {
  const label = "How it works";
  return picture ? <MonoAction type="button">{label}</MonoAction>
    : <MonoAction href="/docs/answers-by-email" target="_blank" rel="noopener noreferrer">{label}</MonoAction>;
}

export function FollowPrivacy({ explain = false, picture = false }: { explain?: boolean; picture?: boolean }) {
  return <PanelNote>{FOLLOW_PRIVACY}{" "}
    {explain && "AskOne can link your account to your questions. "}
    <AnswerGuideLink picture={picture} />
  </PanelNote>;
}
