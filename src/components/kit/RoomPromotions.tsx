import { roomOfferClickHref, roomOfferHref, type RoomOfferVariant } from "@/lib/room-offer";

type OfferProps = { meeting: boolean; variant?: RoomOfferVariant };

/* A closed room has no card of its own since L63 (owner, `2026-12-20`: "Why can't we just use the footer
   promotion everywhere when the room is unbranded?"): with the plugins it repeated the footer's two buttons
   right above it. The footer is the one offer in every room state; this line under the first answered poll
   is the only other one (Phase 014, D6). */
export function SurveyOffer({ meeting, variant }: OfferProps) {
  if (!meeting && variant === "plugins") {
    return <span className="survey__promo">Run polls like this from{" "}
      <a className="room-brand__address" href={roomOfferClickHref("survey", "claude")} target="_blank" rel="noopener noreferrer">
        Claude <span aria-hidden="true">↗&#65038;</span>
      </a>{" "}or{" "}
      <a className="room-brand__address" href={roomOfferClickHref("survey", "chatgpt")} target="_blank" rel="noopener noreferrer">
        ChatGPT <span aria-hidden="true">↗&#65038;</span>
      </a>{" "}— free
    </span>;
  }
  const copy = <>Run polls like this in your own sessions — free · <span className="room-brand__address">askone.org{!meeting && <> <span aria-hidden="true">↗</span></>}</span></>;
  return meeting
    ? <span className="survey__promo">{copy}</span>
    : <a className="survey__promo" href={variant === "today" ? roomOfferClickHref("survey", "askone") : roomOfferHref("survey")}
      target="_blank" rel="noopener noreferrer">{copy}</a>;
}
