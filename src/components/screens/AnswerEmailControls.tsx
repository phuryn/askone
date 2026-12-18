import { ArrowUpRight, Mail } from "lucide-react";
import { Btn, CheckField, Chip, Cluster, FieldHint, Icon, PanelCount, PanelNote, PanelTitle, QuestionGroup } from "@/components/kit";
import { ANSWER_EMAIL, FOLLOW_DELIVERY, HOST_INSTRUCTIONS } from "@/lib/room-copy";
import { AnswerGuideLink, FollowPrivacy } from "./FollowPrivacy";

// The guide renders these same controls without a form, a destination or any actions.
type SettingProps = { picture: true } | {
  picture?: false; checked: boolean; disabled: boolean; onChange: (enabled: boolean) => void; immediate?: boolean;
};

export function AnswersByEmailCheck(props: SettingProps) {
  const immediate = props.picture || props.immediate;
  return <CheckField label={ANSWER_EMAIL.setting} role={immediate ? "switch" : undefined}
    {...(props.picture ? { checked: true, readOnly: true } : {
      name: "answersByEmail", checked: props.checked, "aria-disabled": props.disabled || undefined,
      onChange: event => { if (!props.disabled) props.onChange(event.currentTarget.checked); },
    })}
    help={<>People can follow their questions to get your written answers by email. {HOST_INSTRUCTIONS} <AnswerGuideLink picture={props.picture} /></>}
    detail={immediate
      ? `Turning this off stops new follows and hides the “${ANSWER_EMAIL.waiting}” marks and ${ANSWER_EMAIL.send}. Nothing is emailed from this room while it’s off.`
      : "We remember your organization’s last email choice."} />;
}

export function FollowOffer({ code }: { code?: string }) {
  const picture = !code;
  const button = <Btn type={picture ? "button" : "submit"} variant="ghost" tap>
    {ANSWER_EMAIL.follow} <Icon glyph={ArrowUpRight} />
  </Btn>;
  return <>
    <PanelTitle as={picture ? "p" : "h2"} id={picture ? undefined : "follow-title"}>Get answers by email</PanelTitle>
    <PanelNote>Use a free AskOne account to follow all your questions here. {FOLLOW_DELIVERY}</PanelNote>
    <FollowPrivacy picture={picture} />
    {picture ? <Cluster>{button}</Cluster> :
      <form method="post" target="_blank" rel="noopener" action={`/r/${code}/follow`}>{button}</form>}
    <FieldHint>Opens a new tab where you can sign up or sign in.</FieldHint>
  </>;
}

// The note only while a question in the group still needs approval: shown beside approved
// questions alone, it sent a closed room's host looking for an Approve button (B2 newcomer pass).
export function EmailWaitingGroup({ count, picture, approving }: { count: number; picture?: boolean; approving?: boolean }) {
  return <QuestionGroup as={picture ? "p" : "h3"} note={approving ? "Approve a waiting question before you comment." : undefined}>
    <Icon glyph={Mail} size={16} /> Waiting for an answer by email <Chip><PanelCount>{count}</PanelCount></Chip>
  </QuestionGroup>;
}

export function EmailWaitingMark() {
  return <Chip><Icon glyph={Mail} size={10} /> {ANSWER_EMAIL.waiting}</Chip>;
}
