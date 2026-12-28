import type { ReactNode } from "react";
import { Label, Marquee, MarqueeFoot, Panel, PanelCount, PanelHead, PanelPane, PanelTitle, Stack } from "@/components/kit";
import { SAMPLE_ROOM as room, sampleJoinUrl } from "@/lib/shot-samples";

export function ShotPanel({ title, badge, children }: { title: string; badge?: string; children: ReactNode }) {
  return <Panel as="div">
    <PanelHead><PanelTitle as="p">{title}</PanelTitle>{badge && <PanelCount>{badge}</PanelCount>}</PanelHead>
    <PanelPane><Stack gap="var(--s-4)">{children}</Stack></PanelPane>
  </Panel>;
}

export function GuideJoinCode({ label = "Join code", children }: { label?: string; children?: ReactNode }) {
  return <Marquee code={room.code} label={<Label>{label}</Label>}>
    <MarqueeFoot>{sampleJoinUrl(room.code).replace(/^https?:\/\//, "")}</MarqueeFoot>
    {children}
  </Marquee>;
}
