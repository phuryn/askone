import { Panel, PanelNote, PanelPane, PanelTitle } from "./Panel";
import { Btn, Cluster, Stack } from "./primitives";
import { ROOM_OFFER_APPS } from "./RoomBrand";
import { AudienceAssistantLinks } from "./AssistantLink";
import { roomOfferClickHref, roomOfferHref, type RoomOfferVariant } from "@/lib/room-offer";

type OfferProps = { meeting: boolean; variant?: RoomOfferVariant };

export function ClosedRoomOffer({ meeting, variant }: OfferProps) {
  const plugins = !meeting && variant === "plugins";
  return <div className="closed-offer">
    <Panel labelledBy="closed-offer-title">
      <PanelPane>
        <Stack>
          <PanelTitle id="closed-offer-title">Run your own Q&amp;A — free</PanelTitle>
          <PanelNote>{plugins
            ? "Ask Claude or ChatGPT to set up a room and polls, run them live and recap the questions. Your audience joins in the browser, as you did here. No credit card."
            : <>Questions, votes, polls, quizzes and a wall for the screen. In the browser, or inside {ROOM_OFFER_APPS}. No credit card.</>}</PanelNote>
          {meeting ? <span className="address">askone.org</span> : <Cluster>
            {plugins ? <AudienceAssistantLinks placement="closed" /> : <Btn variant="ghost" tap fullLoad
              href={variant === "today" ? roomOfferClickHref("closed", "askone") : roomOfferHref("closed")} target="_blank" rel="noopener noreferrer">
              Create your room <span aria-hidden="true">↗</span>
            </Btn>}
          </Cluster>}
        </Stack>
      </PanelPane>
    </Panel>
  </div>;
}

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
