"use client";

import { Fragment, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { closeRoom, deletePreparedRoom, duplicateRoom, openPreparedRoom, reopenRoom, type ActionResult } from "@/app/actions";
import { attempt } from "@/lib/action-call";
import type { Room } from "@/lib/rooms";
import type { ActiveRoom } from "@/lib/room-limit";
import { Btn, Cluster, FieldError, Icon, MonoAction, More, Overlay, type MoreActions } from "@/components/kit";
import { CloseRoomButton } from "./CloseRoomButton";
import { ActiveRoomNotice, useOpeningNotice } from "./ActiveRoomNotice";
import { inConsoleMenu, projectorHref, roomActionsFor, roomClosePrompt, type RoomActionEntry } from "./room-actions";

export function RoomActions({ room, canManage, presentation, deleteOnly = false, revealing, repeating, canModerate }: {
  room: Pick<Room, "id" | "code" | "status">;
  canManage: boolean;
  repeating: boolean;
  deleteOnly?: boolean;
} & ({ presentation: "console"; revealing: boolean; canModerate: boolean }
  | { presentation: "popover"; revealing?: never; canModerate?: never })) {
  const announce = useOpeningNotice();
  const [pending, start] = useTransition();
  const [requested, setRequested] = useState<RoomActionEntry["id"]>();
  const [error, setError] = useState<string | null>(null);
  const [holders, setHolders] = useState<ActiveRoom[]>();
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const duplicateRequest = useRef<string | null>(null);
  const entries = roomActionsFor(room.status, { canManage }).filter(action => !deleteOnly || action.id === "delete");

  function run(action: "open" | "close" | "reopen" | "delete" | "duplicate", reservation?: string) {
    if (presentation === "console") setRequested(action);
    setError(null);
    setHolders(undefined);
    start(async () => {
      const form = new FormData();
      form.set("roomId", room.id);
      if (reservation) form.set("reservation", reservation);
      if (action === "duplicate") {
        duplicateRequest.current ??= crypto.randomUUID();
        form.set("requestId", duplicateRequest.current);
      }
      const result = await attempt(async (): Promise<ActionResult & { activeRooms?: ActiveRoom[]; openingNotice?: string; code?: string }> => {
        if (action === "open") return openPreparedRoom(form);
        if (action === "close") return closeRoom(form);
        if (action === "delete") return deletePreparedRoom(form);
        if (action === "duplicate") return duplicateRoom(form);
        const reopened = await reopenRoom({}, form);
        return reopened.error ? { error: reopened.error, activeRooms: reopened.activeRooms } : { ok: true as const };
      });
      if ("error" in result && result.error) {
        setError(result.error);
        if ("activeRooms" in result) setHolders(result.activeRooms);
      }
      else if ("openingNotice" in result && result.openingNotice) announce(result.openingNotice);
      else if (action === "delete") router.push("/rooms");
      else if (action === "duplicate" && "code" in result && typeof result.code === "string") {
        duplicateRequest.current = null;
        router.push(`/rooms/${result.code}`);
      }
    });
  }

  function renderAction(action: RoomActionEntry, more?: MoreActions) {
    const content = <><Icon glyph={action.glyph} size={15} /> {action.label}</>;
    if (action.id === "export-answers-link") return <Btn key={action.id} variant="ghost" size="sm" tap data-room-action={action.id}
      onClick={async () => {
        try { await navigator.clipboard.writeText(new URL(`/r/${room.code}?view=answered`, window.location.origin).href); setCopied(true); more?.close(); }
        catch { setError("Could not copy the answers link. Try again."); }
      }}>{content}</Btn>;
    if (action.id === "projector" || action.id === "export-qa" || action.id === "export-surveys") {
      const href = action.id === "projector" ? projectorHref(room.code, canModerate === true)
        : `/rooms/${room.code}/export${action.id === "export-surveys" ? "/surveys" : ""}`;
      return <Btn key={action.id} variant={action.id === "projector" && presentation === "console" && room.status === "open" ? "primary" : "ghost"} size="sm" tap href={href} data-room-action={action.id}
        // A CSV through the client router stays in its state and takes the next server action
        // (round 85 #1); a plain anchor also stops opening the menu from prefetching both exports.
        target={action.id === "projector" ? "_blank" : undefined} fullLoad
        rel={action.id === "projector" ? "noreferrer" : undefined} onClick={() => more?.close()}>{content}</Btn>;
    }
    if (action.id === "delete") {
      return <MonoAction key={action.id} btn danger data-room-action={action.id} disabled={pending}
        onClick={() => more?.confirm({
          label: "Delete upcoming room", title: "Delete this upcoming room?",
          description: "Its link will stop working. Its draft surveys go with it.",
          action: "Delete", danger: true, onConfirm: () => run("delete"),
        })}>{content}</MonoAction>;
    }
    if (action.id === "close") {
      const prompt = roomClosePrompt(revealing, repeating);
      if (presentation === "console") return <CloseRoomButton key={action.id} roomId={room.id} prompt={prompt} />;
      // Rose at rest, as on the console: the same action may not be red in one
      // place and grey in the other (design review `2026-11-06`). The menu's
      // divider and its confirmation keep the distance from the other items.
      return <Btn key={action.id} variant="danger" size="sm" tap disabled={pending} data-room-action={action.id}
        onClick={() => more?.confirm({ ...prompt, action: "Close room", danger: true, onConfirm: () => run("close") })}>{content}</Btn>;
    }
    const id = action.id;
    const showProgress = pending && (presentation === "popover" || requested === id);
    return <Btn key={id} variant={id === "duplicate" ? "ghost" : "primary"} size="sm" tap
      data-room-action={id} disabled={pending} onClick={() => {
        more?.close(); run(id);
      }}>{showProgress ? id === "open" ? "Opening…" : id === "duplicate" ? "Duplicating…" : "Reopening…" : content}</Btn>;
  }

  if (!entries.length) return null;
  const refusal = error && <ActiveRoomNotice error={error} rooms={holders} pending={pending} target={room.code}
    onRelease={room.status === "prepared" ? reservation => run("open", reservation) : undefined} />;
  if (presentation === "popover") return <>
    <More disabled={pending}>{more => entries.map(action => <Fragment key={action.id}>
      {action.id === "close" && <hr className="overlay__rule" />}{renderAction(action, more)}
    </Fragment>)}</More>
    {copied && <span role="status">Answers link copied.</span>}
    {error && (holders ? <Overlay presentation="dialog" open label="Active rooms" title="Active rooms" onClose={() => setError(null)}>
      {refusal}
    </Overlay> : <FieldError>{error}</FieldError>)}
  </>;

  const menu = entries.filter(inConsoleMenu);
  return <><Cluster label="Room actions" className="room-actions">
    {entries.filter(action => !inConsoleMenu(action)).map(action => action.id === "close"
      ? <Cluster key={action.id} push className="room-actions__close">{renderAction(action)}</Cluster>
      : renderAction(action))}
    {menu.length > 0 && <More disabled={pending}>
      {more => menu.map(action => <Fragment key={action.id}>
        {action.id === "delete" && <hr className="overlay__rule" />}{renderAction(action, more)}
      </Fragment>)}
    </More>}
  </Cluster>
    {pending && requested === "duplicate" && <span role="status">Duplicating…</span>}
    {copied && <span role="status">Answers link copied.</span>}
    {refusal}
  </>;
}
