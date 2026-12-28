import { UserButton } from "@clerk/nextjs";
import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import {
  Bar, Btn, Chip, Cluster, Empty, EmptyBody, EmptyFine, EmptyTitle, Icon, Label, Lamp,
  Marquee, Page, PageFoot, PageHead, Panel, PanelHead, PanelTitle, PanelCount, Screen, Table, TableCode,
  TableHead, TableStat, TableName, TableRow,
} from "@/components/kit";
import type { Room, WorkspaceView } from "@/lib/rooms";
import { MAX_PREPARED_ROOMS } from "@/lib/limits";
import { pluralLabel } from "@/lib/format";
import { ROOM_RETENTION } from "@/lib/organization-retention";
import { ACTIVE_ROOM_DEFINITION, formatRoomStartTime } from "@/lib/room-schedule";
import { OpeningFeedback } from "./ActiveRoomNotice";
import { AutoRefresh } from "./AutoRefresh";
import { AssistantPromotion } from "./AssistantPromotion";
import { NewRoom } from "./OpenRoomForm";
import { RoomMore } from "./RoomMore";
import { WorkspaceOrganizationSwitcher } from "./WorkspaceOrganizationSwitcher";

/** All rooms have the same route and sibling action region. The dashboard is
 * a scan of the workspace; the marquee and working console belong to the room. */
export function HostRooms({ open, prepared, reopening = [], closed, closedCount, workspace, nextCursor, cursor, promotion, lastAnswersByEmail, startNew, leanCoffee }: {
  startNew?: boolean;
  leanCoffee?: boolean;
  lastAnswersByEmail?: boolean;
  open: Room[]; prepared: Room[]; reopening?: Room[]; closed: Room[]; closedCount: number;
  nextCursor: string | null; cursor: string | null; workspace: WorkspaceView;
  promotion?: ReactNode;
}) {
  const { canManage } = workspace;
  const active = open.length + prepared.filter(room => room.nextAutoOpenAt).length + reopening.length;
  const empty = active === 0 && prepared.length === 0 && closedCount === 0;
  return <Screen>
    <AutoRefresh />
    <Bar live={open.length > 0} plan={workspace.plan} account={<Cluster>
      <WorkspaceOrganizationSwitcher organization={workspace.organization} canManage={workspace.canManage} canTokens={workspace.canTokens} canBilling={workspace.canBilling} invoicesEnabled={workspace.invoicesEnabled} /><UserButton />
    </Cluster>} />
    <Page><OpeningFeedback organization={workspace.organization}>
      {promotion}
      <NewRoom canManage={canManage} organization={workspace.organization} limit={workspace.activeRoomLimit}
        startNew={startNew} leanCoffee={leanCoffee} lastAnswersByEmail={lastAnswersByEmail}
        preparedDisabled={prepared.length >= MAX_PREPARED_ROOMS}
        actions={canManage ? <Btn variant="ghost" tap href="/rooms/branding">Branding</Btn> : undefined}
        fallback={<PageHead title="Rooms">
          <Cluster>
            <Chip><Icon glyph={ShieldCheck} size={11} /> Moderator</Chip>
          </Cluster>
        </PageHead>} />
      {empty ? <NoRoom canManage={canManage} workspace={workspace} /> : <>
        <PageFoot>{active} active {active === 1 ? "room" : "rooms"} · {workspace.plan} allows up to {workspace.activeRoomLimit}. {ACTIVE_ROOM_DEFINITION}</PageFoot>
        <RoomGroup title="Live" rooms={open} count={open.length} canManage={canManage} empty="No rooms live." />
        <RoomGroup title="Upcoming" rooms={prepared} count={prepared.length} canManage={canManage} empty="No upcoming rooms." />
        {reopening.length > 0 && <RoomGroup title="Closed until next session" rooms={reopening} count={reopening.length} canManage={canManage} empty="" />}
        <RoomGroup title="Past" rooms={closed} count={closedCount} canManage={canManage} empty="No past rooms on this page." />
      </>}
      {(cursor || nextCursor) && <Cluster>
        {cursor && <Btn variant="ghost" href="/rooms">First closed rooms</Btn>}
        {nextCursor && <Btn variant="ghost" href={`/rooms?after=${encodeURIComponent(nextCursor)}`}>More closed rooms</Btn>}
      </Cluster>}
      {workspace.canTokens && <AssistantPromotion organizationId={workspace.organization} />}
      {!empty && <PageFoot>{canManage
        ? `Open an upcoming room from its console or schedule it under Next session. Closing keeps the Q&A and its link. ${ROOM_RETENTION}`
        : "Open a room to moderate its questions. An administrator manages the room's lifecycle."}</PageFoot>}
    </OpeningFeedback></Page>
  </Screen>;
}

function RoomGroup({ title, rooms, count, canManage, empty }: {
  title: string; rooms: Room[]; count: number; canManage: boolean; empty: string;
}) {
  const scheduled = title !== "Live" && title !== "Past";
  return <Panel>
    <PanelHead>{title === "Live" && <Lamp state={count > 0 ? "live" : undefined} />}<PanelTitle>{title}</PanelTitle><PanelCount>{count}</PanelCount></PanelHead>
    <Table rooms cols={scheduled ? "minmax(0, 1.6fr) minmax(0, .7fr) minmax(0, 1.5fr) minmax(0, 1fr)" : "minmax(0, 1.6fr) minmax(0, .8fr) repeat(3, minmax(0, .7fr)) minmax(0, 1fr)"}>
      <TableHead columns={scheduled ? ["Room", "Code", "Starts", "Moderation"] : ["Room", "Code", "Questions", "Waiting", "Participants", title === "Live" ? "Open for" : "Closed on"]} />
      {rooms.map((room) => <TableRow key={room.code} href={`/rooms/${room.code}`} prefetch={false}
        actions={<RoomMore room={room} canManage={canManage} />}>
        <TableName>{room.name}</TableName><TableCode>{room.code}</TableCode>
        {scheduled ? <>
          <TableStat label="Starts">{room.nextAutoOpenAt ? "Opens by itself · " : room.startsAt ? "Manual · " : ""}
            {formatRoomStartTime(room.startsAt, room.startsTz) ?? "Not set"}</TableStat>
          <TableStat label="Moderation">{room.moderation === "ai" ? "AI first" : room.moderated ? "Held for review" : "Questions appear immediately"}</TableStat>
        </> : <>
          <TableStat label={pluralLabel(room.questionCount, "question")}>{room.questionCount}</TableStat>
          {/* Attention colour only where it can be acted on in the moment: a
              past room's waiting questions are history (owner, `2026-11-07`,
              design review call 7). */}
          {room.waiting > 0 ? <TableStat label="waiting" waiting={room.status !== "closed"}>{room.waiting}</TableStat> : <span />}
          <TableStat label={pluralLabel(room.joinedTotal ?? 0, "participant")}>{room.joinedTotal ?? 0}</TableStat>
          <TableStat label={room.status === "open" ? "Open for" : "Closed on"}>{room.status === "open" ? (room.nextAutoOpenAt ? `${room.openFor ?? "—"} · Opens by itself on ${formatRoomStartTime(room.nextAutoOpenAt, room.startsTz)}` : room.openFor ?? "—") : room.closedOn ?? "—"}</TableStat>
        </>}
      </TableRow>)}
    </Table>
    {rooms.length === 0 && <Empty><EmptyBody small>{empty}</EmptyBody></Empty>}
  </Panel>;
}

function NoRoom({ canManage, workspace }: { canManage: boolean; workspace: WorkspaceView }) {
  return <Panel>
    <PanelHead><Lamp /><Label>No rooms yet</Label></PanelHead>
    <Empty>
      <Marquee code="------" unlit className="empty__ghost" />
      <EmptyTitle>{canManage ? "Open a room and the code lights up." : "No rooms here yet."}</EmptyTitle>
      <EmptyBody>{canManage
        ? "Open now to take questions, or save an upcoming room and share its link ahead of time. Your audience needs no account."
        : "When an administrator opens a room or saves an upcoming one, it appears here."}</EmptyBody>
      <EmptyFine>{workspace.plan} plan · up to {workspace.activeRoomLimit} active rooms at a time · up to {workspace.participantCap.toLocaleString("en-US")} people per room. {ACTIVE_ROOM_DEFINITION}</EmptyFine>
    </Empty>
  </Panel>;
}
