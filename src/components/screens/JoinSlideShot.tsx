import type { CSSProperties } from "react";
import { Btn, Chip, Panel, PanelHead, PanelPane, PanelTitle, Qr, Stack } from "@/components/kit";
import { SLIDES_COPY } from "@/lib/google-slides-copy";
import { buildJoinSlideRequests, joinSlideId } from "@/lib/google-slides-requests";
import { joinCodePicture } from "@/lib/qr-picture";
import { SAMPLE_ROOM, sampleJoinUrl } from "@/lib/shot-samples";

type Placement = {
  size: { width: { magnitude: number } };
  transform: { translateX: number; translateY: number };
};

const slideWidth = 720;
const slideHeight = 405;
function position({ size, transform }: Placement): CSSProperties {
  return {
    left: `${transform.translateX / slideWidth * 100}%`,
    top: `${transform.translateY / slideHeight * 100}%`,
    width: `${size.width.magnitude / slideWidth * 100}%`,
  };
}

export function JoinSlideShot() {
  const url = sampleJoinUrl(SAMPLE_ROOM.code);
  const slideId = joinSlideId("00000000-0000-4000-8000-000000000001");
  const { requests } = buildJoinSlideRequests({
    revisionId: "example",
    pageSize: { width: { magnitude: slideWidth, unit: "PT" }, height: { magnitude: slideHeight, unit: "PT" } },
    slides: [],
  }, SAMPLE_ROOM.code, new URL(url).origin, slideId);
  const content = requests.flatMap(request => {
    if (request.insertText) {
      const { objectId, text } = request.insertText as { objectId: string; text: string };
      return [{ objectId, text }];
    }
    return [];
  });
  const placements = requests.flatMap(request => {
    const element = (request.createShape ?? request.createImage) as { objectId: string; elementProperties: Placement } | undefined;
    return element ? [element] : [];
  });

  return <div className="shot__integration-layout shot__integration-layout--slides">
    <div className="shot__join-slide" data-theme="light">
      {placements.map(({ objectId, elementProperties }) => {
        const part = objectId.slice(slideId.length + 1);
        const style = position(elementProperties);
        return part === "qr"
          ? <div className="shot__slide-qr" key={objectId} style={style}><Qr code={joinCodePicture(url)} /></div>
          : <p className={`shot__slide-${part}`} key={objectId} style={style}>
            {content.find(item => item.objectId === objectId)?.text}
          </p>;
      })}
    </div>
    <Panel as="div">
      <PanelHead><PanelTitle as="p">AskOne</PanelTitle><Chip tone="live">{SLIDES_COPY.open}</Chip></PanelHead>
      <PanelPane><Stack gap="var(--s-3)">
        <Btn type="button" variant="primary">{SLIDES_COPY.insert}</Btn>
        <Btn type="button" variant="ghost">{SLIDES_COPY.update}</Btn>
        <Btn type="button" variant="ghost">{SLIDES_COPY.admin}</Btn>
        <Btn type="button" variant="ghost">{SLIDES_COPY.wall}</Btn>
      </Stack></PanelPane>
    </Panel>
  </div>;
}
