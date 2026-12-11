import { Panel, PanelNote, PanelPane, PanelTitle } from "./Panel";
import { Btn, Cluster, Stack } from "./primitives";
import { ROOM_OFFER_APPS, roomOfferHref } from "./RoomBrand";

export function ClosedRoomOffer({ meeting }: { meeting: boolean }) {
  return <div className="closed-offer">
    <Panel labelledBy="closed-offer-title">
      <PanelPane>
        <Stack>
          <PanelTitle id="closed-offer-title">Run your own Q&amp;A — free</PanelTitle>
          <PanelNote>Questions, votes, polls, quizzes and a wall for the screen. In the browser, or inside {ROOM_OFFER_APPS}. No credit card.</PanelNote>
          {meeting ? <span className="address">askone.org</span> : <Cluster>
            <Btn variant="ghost" tap href={roomOfferHref("closed")} target="_blank" rel="noopener noreferrer">
              Create your room <span aria-hidden="true">↗</span>
            </Btn>
          </Cluster>}
        </Stack>
      </PanelPane>
    </Panel>
  </div>;
}

export function SurveyOffer({ meeting }: { meeting: boolean }) {
  const copy = <>Run polls like this in your own sessions — free · <span className="room-brand__address">askone.org{!meeting && <> <span aria-hidden="true">↗</span></>}</span></>;
  return meeting
    ? <span className="survey__promo">{copy}</span>
    : <a className="survey__promo" href={roomOfferHref("survey")} target="_blank" rel="noopener noreferrer">{copy}</a>;
}
