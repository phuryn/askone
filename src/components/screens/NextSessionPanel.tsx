"use client";

import { useRef, useState, useTransition } from "react";
import { CalendarPlus, Copy } from "lucide-react";
import { saveNextSession } from "@/app/actions";
import { attempt } from "@/lib/action-call";
import type { ActiveRoom } from "@/lib/room-limit";
import { activeRoomAllowance, ACTIVE_ROOM_DEFINITION, AUTO_OPEN_LABEL, CARRY_OVER_HELP, SESSION_REPEATS, nextSessionHint, sessionInvite,
  sessionDisplayTime,
  type SessionRepeat, type SessionSchedule } from "@/lib/room-schedule";
import type { HostRoomView } from "@/lib/rooms";
import { instantToWallTime } from "@/lib/time";
import type { NextSessionInput } from "@/lib/validation";
import { Btn, CheckField, Cluster, FieldDateTime, FieldGroup, FieldInput, FieldSelect,
  Icon, PanelDisclosure, PanelNote, PanelPane, Stack } from "@/components/kit";
import { useDeviceZone } from "./useDeviceZone";
import { ActiveRoomNotice } from "./ActiveRoomNotice";

type Draft = { date: string; repeat: SessionRepeat; autoOpen: boolean; carryOver: boolean; expected: SessionSchedule };

export function NextSessionPanel({ code, name, url, organization, canManage, limit, fold, schedule, closed }: {
  code: string; name: string; url: string; organization: string; canManage: boolean; limit: number;
  fold: boolean; schedule: NonNullable<HostRoomView["nextSession"]>;
  closed: boolean;
}) {
  const { startsAt, startsTz, repeat, autoOpen, carryOver } = schedule;
  const planned = !!(startsAt && startsTz);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState<string>();
  const [copyNotice, setCopyNotice] = useState("");
  const [holders, setHolders] = useState<ActiveRoom[]>();
  const [error, setError] = useState("");
  const [keepOpen, setKeepOpen] = useState(false);
  const inviteField = useRef<HTMLDivElement>(null);
  const value = draft ?? {
    expected: { startsAt, startsTz, repeat, autoOpen, carryOver },
    date: startsAt && startsTz ? instantToWallTime(startsAt, startsTz) : "",
    repeat, autoOpen: planned ? autoOpen : true, carryOver,
  };
  // A freshly opened console can paint before onSubmit is attached. Until
  // hydration, editing and saving would reload the page and lose the draft.
  const browserZone = useDeviceZone();
  const disabled = pending || !browserZone;
  const timeZone = value.expected.startsTz ?? browserZone;
  const hint = nextSessionHint(schedule);
  const invite = startsAt && startsTz && sessionInvite(name, code, url, startsAt, startsTz, repeat);
  const opensAgain = closed && autoOpen && startsAt
    ? `Opens again by itself on ${sessionDisplayTime(startsAt, startsTz ?? "UTC")}, with the same code and link. Until then, people can read this session’s questions.`
    : null;

  function change(patch: Partial<Draft>) {
    setNotice(undefined);
    setError("");
    setHolders(undefined);
    setDraft({ ...value, ...patch });
  }

  function save(schedule: NextSessionInput | null) {
    setNotice(undefined);
    setCopyNotice("");
    setError("");
    setHolders(undefined);
    setKeepOpen(true);
    start(async () => {
      const result = await attempt(() => saveNextSession(code, { organization, schedule, expected: value.expected }));
      // Updates after await need their own transition. Commit the receipt and
      // draft reset with the refreshed schedule, never over the previous invite.
      start(() => {
        if ("error" in result) {
          if ("stale" in result && result.stale) setDraft(null);
          if ("activeRooms" in result) setHolders(result.activeRooms);
          setError(result.error);
        } else {
          setDraft(null);
          setNotice(schedule ? "Saved" : "Schedule removed. Nothing opens by itself.");
        }
      });
    });
  }

  if (!canManage) return <PanelDisclosure title="Next session" hint={hint}>
    <PanelPane divided><PanelNote>{opensAgain ?? (planned ? `Time zone ${startsTz}.` : "No date has been set.")}</PanelNote></PanelPane>
  </PanelDisclosure>;

  return <PanelDisclosure title="Next session" hint={hint} open={keepOpen || (planned && !fold)}>
    <PanelPane divided>
      <Stack>
        <form aria-label="Next session schedule" onSubmit={(event) => {
          event.preventDefault();
          if (!timeZone || disabled) return;
          save({
            startsAt: value.date, startsTz: timeZone,
            repeat: value.repeat, autoOpen: value.autoOpen,
            ...(value.repeat !== "none" && { carryOver: value.carryOver }),
          });
        }}>
          <Stack>
            <PanelNote>{value.date
              ? "Use this room for every session: the code, link and QR stay the same."
              : "Running this again? Set the next date: the code, link and QR stay the same, and the room can open by itself."}</PanelNote>
            <FieldDateTime label="Next session" required step="any" value={value.date} disabled={disabled}
              onChange={(event) => change({ date: event.target.value })}
              hint={timeZone ?? "Your browser’s time zone"} />
            {value.date && <>
              <FieldGroup label="Repeats"><FieldSelect aria-label="Repeats" value={value.repeat} disabled={disabled}
                onChange={(event) => {
                  const repeat = event.target.value as SessionRepeat;
                  change({ repeat, ...(repeat === "none" && { carryOver: false }) });
                }}>
                {Object.entries(SESSION_REPEATS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </FieldSelect></FieldGroup>
              <CheckField label={AUTO_OPEN_LABEL} checked={value.autoOpen} disabled={disabled}
                onChange={(event) => change({ autoOpen: event.target.checked })}
                help={`${activeRoomAllowance(limit)} ${ACTIVE_ROOM_DEFINITION}`}
                detail="Press Close room when a session ends. If it’s still open at the next start time, the new session starts anyway." />
              {value.repeat !== "none" && <CheckField label="Carry over unanswered questions" checked={value.carryOver} disabled={disabled}
                onChange={(event) => change({ carryOver: event.target.checked })}
                help={CARRY_OVER_HELP.on}
                detail={`${CARRY_OVER_HELP.off} Find past questions under Earlier.`} />}
            </>}
            <Cluster>
              <Btn variant="ghost" tap type="submit" disabled={disabled}>Save schedule</Btn>
              {planned && <Btn variant="ghost" tap type="button" disabled={disabled} onClick={() => save(null)}>Remove schedule</Btn>}
              <span role="status">{pending ? "Saving…" : notice}</span>
            </Cluster>
            {error && <ActiveRoomNotice error={error} rooms={holders} />}
          </Stack>
        </form>
        {opensAgain && <PanelNote>{opensAgain}</PanelNote>}
        {invite && <>
          <div ref={inviteField}>
            <FieldGroup label="The invite"><FieldInput readOnly disabled={pending} value={invite}
              aria-label="The invite" rows={2} style={{ fieldSizing: "content" }} /></FieldGroup>
          </div>
          <Cluster>
            <Btn variant="ghost" tap fullLoad disabled={pending}
              href={pending ? undefined : `/rooms/${code}/calendar`} download={`askone-${code}.ics`}>
              <Icon glyph={CalendarPlus} /> Add to calendar
            </Btn>
            <Btn variant="ghost" tap type="button" disabled={pending} onClick={async () => {
              try {
                await navigator.clipboard.writeText(invite);
                setCopyNotice("Invite copied.");
              } catch {
                const field = inviteField.current?.querySelector("textarea");
                field?.focus();
                field?.select();
                setCopyNotice("Invite selected. Copy it from the field.");
              }
            }}><Icon glyph={Copy} /> Copy the invite</Btn>
            <span role="status">{copyNotice}</span>
          </Cluster>
        </>}
      </Stack>
    </PanelPane>
  </PanelDisclosure>;
}
