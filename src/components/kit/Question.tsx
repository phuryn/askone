import type { ComponentProps, ReactNode, Ref } from "react";
import { ArrowUp } from "lucide-react";
import { Icon } from "./Icon";
import { PanelNote, PanelSubtitle } from "./Panel";

/** A heading inside one ordered list. Rows keep their keys across group changes. */
export function QuestionGroup({ children, note, secondary, as }: {
  children: ReactNode; note?: ReactNode; secondary?: boolean; as?: "h3" | "p";
}) {
  return <div className={secondary ? "qgroup qgroup--rest" : "qgroup"}>
    <PanelSubtitle as={as}>{children}</PanelSubtitle>
    {note && <PanelNote>{note}</PanelNote>}
  </div>;
}

/** `.qrow` — rank gutter, the question, its state.
 *  The gutter numeral is the question's position and moves when the room votes;
 *  an answered question gives up its number and takes a mint check. */
export function QRow({
  variant,
  gutter,
  text,
  answer,
  meta,
  pinMeta,
  actions,
  vote,
  menu,
  rowRef,
  minHeight,
}: {
  variant?: "pinned" | "answered" | "pending";
  gutter: ReactNode;
  text: string;
  /** A host comment belongs beneath the question, inside its reading column. */
  answer?: ReactNode;
  meta?: ReactNode;
  pinMeta?: boolean;
  /** `.qrow__actions` — the decisions a moderator can take on this question.
   *  It sits under the meta line rather than beside the vote, because a
   *  moderator works down a column of questions and a control that moves with
   *  the text length would be a control they have to hunt for. Added
   *  `2026-09-03`, building `007`. */
  actions?: ReactNode;
  vote: ReactNode;
  /** `.more` and what it opens — the row's overflow (`kit.css § 9b`). It
   *  lives in the vote's column, level with the last line of `actions`, so
   *  the routine verbs keep their whole line on a phone and the `…` is still
   *  on it, not under it. Its popover floats in the native top layer. Added
   *  `2026-09-16`, the day a phone showed Approve · Reject on one line and the
   *  `…` alone on the next. */
  menu?: ReactNode;
  rowRef?: Ref<HTMLElement>;
  minHeight?: number;
}) {
  return (
    <article ref={rowRef} style={minHeight === undefined ? undefined : { minHeight }}
      className={["qrow", variant && `qrow--${variant}`, answer && "qrow--has-comment"].filter(Boolean).join(" ")}>
      <span className="qrow__rank">{gutter}</span>
      <div className="qrow__main">
        <p className="qrow__text">{text}</p>
        {answer}
        {meta && <div className={pinMeta ? "qrow__meta qrow__meta--pin" : "qrow__meta"}>{meta}</div>}
        {actions && <div className="qrow__actions">{actions}</div>}
      </div>
      {vote}
      {menu}
    </article>
  );
}

/** `.qrow__by` — a display name, or a line about who can see this. */
export function By({ children }: { children: ReactNode }) {
  return <span className="qrow__by">{children}</span>;
}

export function QuestionAgeText({ children, dateTime }: { children: ReactNode; dateTime?: string }) {
  return dateTime
    ? <time className="qrow__age" dateTime={dateTime}>{children}</time>
    : <span className="qrow__age">{children}</span>;
}

/** `.vote--count` — the same column on a member's screen, where nobody votes:
 *  the count as plain tabular text under its arrow, never a box that looks
 *  pressable (owner, `2026-11-07`, design review call 4). */
export function VoteCount({ count }: { count: number }) {
  return <span className="vote vote--count">
    <Icon glyph={ArrowUp} size={14} />
    <b>{count}</b>
    <span className="visually-hidden">{count === 1 ? " vote" : " votes"}</span>
  </span>;
}

/** `.vote` — the participant's whole power, pressed once to add or remove it. */
export function Vote({
  count,
  on,
  ...rest
}: ComponentProps<"button"> & { count: number; on?: boolean }) {
  return (
    <button
      className={on ? "vote is-on" : "vote"}
      aria-pressed={on}
      aria-label={on ? "Remove upvote" : "Upvote this question"}
      {...rest}
    >
      <Icon glyph={ArrowUp} size={14} />
      <b>{count}</b>
    </button>
  );
}
