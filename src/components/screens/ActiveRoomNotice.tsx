"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { ActiveRoom } from "@/lib/room-limit";
import { Btn, Cluster, FieldError, Panel, PanelPane, PanelNote, Stack } from "@/components/kit";

// Opening a room moves its row and closes New room. Keep the receipt on
// the page instead of in either of those short-lived controls.
const OpeningContext = createContext<(notice: string) => void>(() => {});
export function useOpeningNotice() { return useContext(OpeningContext); }

export function OpeningFeedback({ organization, children }: { organization: string; children: ReactNode }) {
  const [notice, setNotice] = useState<{ organization: string; message: string }>();
  const result = useRef<HTMLDivElement>(null);
  useEffect(() => { if (notice) result.current?.focus(); }, [notice]);
  return <OpeningContext.Provider value={message => setNotice({ organization, message })}>
    {notice && notice.organization === organization && <div tabIndex={-1} ref={result} role="status">
      <Panel><PanelPane><Cluster>
        <PanelNote>{notice.message}</PanelNote>
        <Btn type="button" size="sm" tap variant="ghost" onClick={() => setNotice(undefined)}>Dismiss</Btn>
      </Cluster></PanelPane></Panel>
    </div>}
    {children}
  </OpeningContext.Provider>;
}

/** Open each console in a new tab so the original draft survives. */
export function ActiveRoomNotice({ error, rooms, pending, onRelease, target }: {
  error: string; rooms?: ActiveRoom[]; pending?: boolean; target?: string;
  onRelease?: "submit" | ((reservation: string) => void);
}) {
  const message = <span role="alert"><FieldError>{error}</FieldError></span>;
  if (!rooms?.length) return message;
  return <Stack gap="var(--s-2)">
    {message}
    {rooms.map(room => <Cluster key={room.code}>
      <Btn variant="ghost" size="sm" tap className="btn--wrap" href={`/rooms/${room.code}`}
        fullLoad target="_blank" rel="noreferrer">{room.name} ({room.code})</Btn>
      <PanelNote>{room.state}</PanelNote>
      {onRelease && room.reservation && <Btn variant="ghost" size="sm" tap className="btn--wrap"
        disabled={pending}
        {...(onRelease === "submit"
          ? { type: "submit" as const, formNoValidate: true, "data-intent": "open", name: "reservation", value: room.reservation }
          : { type: "button" as const, onClick: () => onRelease(room.reservation!) })}>
        Stop {room.name} ({room.code}) opening by itself and open {target ?? "the new room"} now
      </Btn>}
    </Cluster>)}
  </Stack>;
}
