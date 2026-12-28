"use client";

import { useActionState, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { openRoom, type OpenRoomState } from "@/app/actions";
import { attempt } from "@/lib/action-call";
import { Btn, Choice, ChoiceMore, Choices, Cluster, Field, FieldDateTime, FieldGroup, FieldLine, Icon, Label, Overlay, PageHead, PanelNote, PanelTitle, type OverlayHandle } from "@/components/kit";
import { MODERATION_CHOICES } from "@/lib/moderation-copy";
import { MAX_PREPARED_ROOMS, MAX_ROOM_NAME } from "@/lib/limits";
import { FREE } from "@/lib/plan";
import { ORGANIZATION_FIELD } from "@/lib/organization-binding";
import { roomRequestKey } from "@/lib/room-request";
import { LEAN_COFFEE } from "@/lib/room-discussion";
import { DiscussionField } from "./RoomDiscussion";
import { roomName, roomSchedule } from "@/lib/validation";
import type { ModerationMode } from "@/lib/rooms";
import { ROOM_LABELS } from "@/lib/room-copy";
import { ActiveRoomNotice, useOpeningNotice } from "./ActiveRoomNotice";
import { activeRoomAllowance, ACTIVE_ROOM_DEFINITION, UPCOMING_HINT } from "@/lib/room-schedule";
import { AnswersByEmailCheck } from "./AnswerEmailControls";

/** The same attempt keeps its request id after an uncertain response. Changing
 * any field (including intent or organization) starts a fresh attempt; SQL owns
 * both quotas. */
type OpenRoomFormProps = { leanCoffee?: boolean; organization: string; preparedDisabled?: boolean; limit?: number; lastAnswersByEmail?: boolean };

/** Keeps the form bound to the organization its draft and request id belong to
 *  across refreshes — whether the dialog is open or closed — so an A→B→A switch
 *  in another tab while closed does not drop an uncertain retry's request id.
 *  Rebinding happens only when the dialog opens (or when mounting with no
 *  existing binding), so a same-tab switch from A to B still gives B a clean
 *  form and a fresh request id. Quota updates for the bound organization always
 *  flow through. */
export function nextNewRoomBinding(
  current: OpenRoomFormProps | null,
  incoming: OpenRoomFormProps,
  opening: boolean,
): OpenRoomFormProps {
  if (!current) return incoming;
  if (current.organization === incoming.organization) {
    return current.preparedDisabled === incoming.preparedDisabled
      && current.limit === incoming.limit
      && current.lastAnswersByEmail === incoming.lastAnswersByEmail
      ? current
      : incoming;
  }
  return opening ? incoming : current;
}

/** A dialog (owner, `2026-11-07`: "this should be a popup"), and it closes once
 * the room exists: until then a created room left the form open above the
 * list, with nothing saying it had worked (owner, the same day). Closing by any
 * path keeps the dialog, its draft and its request identity mounted for the
 * bound organization until opened for another organization, so reopening an
 * uncertain attempt (even after an A→B→A switch while closed) cannot create a
 * second room; opening after a switch to another organization remounts the form
 * clean; an already-open dialog stays mounted until closed even if `canManage`
 * flips behind it; while a create is in flight nothing but the form's own
 * outcome closes it. */
export function NewRoom({ actions, fallback, canManage = true, organization, preparedDisabled, limit, lastAnswersByEmail, startNew, leanCoffee }: OpenRoomFormProps & {
  startNew?: boolean;
  actions?: ReactNode;
  fallback?: ReactNode;
  canManage?: boolean;
}) {
  const [shown, setShown] = useState(canManage && !!startNew);
  const [pending, setPending] = useState(false);
  const incoming: OpenRoomFormProps = { leanCoffee, organization, preparedDisabled, limit, lastAnswersByEmail };
  const mountForm = canManage || shown;
  const [bound, setBound] = useState<OpenRoomFormProps | null>(() => mountForm ? incoming : null);
  const next = mountForm ? nextNewRoomBinding(bound, incoming, false) : null;
  if (next !== bound) setBound(next);
  const dialog = useRef<OverlayHandle>(null);
  return <>
    {canManage ? <PageHead title="Rooms"><Cluster>{actions}<Btn variant="primary" tap aria-haspopup="dialog"
      aria-expanded={shown} aria-controls="new-room-form" onClick={() => {
        if (!shown) {
          const opened = nextNewRoomBinding(next, incoming, true);
          if (opened !== bound) setBound(opened);
        }
        setShown(true);
      }}>
      <Icon glyph={Plus} /> {ROOM_LABELS.newRoom}</Btn></Cluster></PageHead> : fallback}
    {next && <Overlay ref={dialog} id="new-room-form" presentation="dialog" label={ROOM_LABELS.newRoom} open={shown}
      title={<PanelTitle>{ROOM_LABELS.newRoom}</PanelTitle>} undismissable={pending} closeDisabled={pending}
      onClose={() => setShown(false)}>
      <OpenRoomForm key={next.organization} {...next} onClose={() => dialog.current?.close()} onCreated={() => setShown(false)}
        onPendingChange={setPending} />
    </Overlay>}
  </>;
}

/** Enter submits the form's first button. When a start time asks for Save as
 *  upcoming and saving is refused, that first button is Open now, so Enter
 *  would open the room live and drop the time the person typed (review round
 *  1, `2026-11-07`). Enter then does nothing; Open now stays one deliberate
 *  press away. Every other fallback keeps Enter. */
export function enterSubmits(wanted: "open" | "prepare", defaultIntent: "open" | "prepare") {
  return !(wanted === "prepare" && defaultIntent === "open");
}

export function OpenRoomForm({ leanCoffee, organization, preparedDisabled = false, limit = FREE.activeRoomLimit, lastAnswersByEmail, onClose, onCreated, onPendingChange }: OpenRoomFormProps & {
  onClose?: () => void;
  /** Runs after the server confirmed the room; the dialog closes on it. */
  onCreated?: () => void;
  onPendingChange?: (pending: boolean) => void;
}) {
  const announce = useOpeningNotice();
  const [boundOrganization] = useState(organization);
  const request = useRef<{ key: string; id: string } | null>(null);
  const created = useRef(false);
  const intent = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  // AI is the default (owner, `2026-09-21`). It is the only one of the three
  // that protects a room without asking anyone to watch it, and a host who
  // wants neither protection nor work has to say so deliberately.
  const [moderation, setModeration] = useState<ModerationMode>("ai");
  const [emailDraft, setEmailDraft] = useState<boolean>();
  const [voteLimit, setVoteLimit] = useState(leanCoffee ? String(LEAN_COFFEE.votes) : "");
  const [questionMinutes, setQuestionMinutes] = useState(leanCoffee ? String(LEAN_COFFEE.minutes) : "");
  const [startsAt, setStartsAt] = useState("");
  const reasonId = useId();
  // Only the prepared-room cap disables a button. A host who frees an active
  // slot in another tab can immediately retry the same draft here.
  const unavailable = (mode: "open" | "prepare") => mode === "prepare" && preparedDisabled;
  const wanted = startsAt ? "prepare" : "open";
  const defaultIntent = unavailable(wanted) ? "open" : wanted;
  const enterBlocked = !enterSubmits(wanted, defaultIntent);
  const [state, formAction, pending] = useActionState<OpenRoomState, FormData>(
    async (previous, form) => {
      form.set(ORGANIZATION_FIELD, boundOrganization);
      const startsTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      form.set("startsTz", startsTz);
      const mode = form.get("intent");
      if (!roomName.safeParse(form.get("name")).success) return { error: "Choose a shorter room name." };
      if (mode === "prepare" && !roomSchedule.safeParse({ startsAt: form.get("startsAt"), startsTz }).success) {
        return { error: "Enter a valid start date and time zone." };
      }
      // The key *is* the retry rule: same payload, same id, so SQL replays the
      // room already made; different payload, new id, so a changed mind makes a
      // different room. Nothing else may reset it — a reset on every keystroke
      // would mint a fresh id for an edit the server never sees, which is how
      // an uncertain Open now plus a nudge of Starts opened a second room.
      const answersByEmail = lastAnswersByEmail === undefined ? undefined : form.has("answersByEmail");
      if (answersByEmail !== undefined) {
        form.set("answersByEmail", answersByEmail ? "on" : "off");
        setEmailDraft(answersByEmail);
      }
      const key = roomRequestKey(mode === "prepare" ? "prepare" : "open", {
        answersByEmail,
        voteLimit, questionMinutes,
        organization: boundOrganization,
        name: String(form.get("name") ?? ""),
        moderation: String(form.get("moderation")) as ModerationMode,
        startsAt: String(form.get("startsAt") ?? ""),
        startsTz,
      });
      if (!request.current || request.current.key !== key) request.current = { key, id: crypto.randomUUID() };
      form.set("requestId", request.current.id);
      const result = await attempt(() => openRoom(previous, form));
      if (!result.error) {
        request.current = null;
        setName("");
        setStartsAt("");
        setModeration("ai");
        setEmailDraft(undefined);
        setVoteLimit("");
        setQuestionMinutes("");
        created.current = true;
      }
      return result;
    }, {},
  );
  useEffect(() => { onPendingChange?.(pending); }, [pending, onPendingChange]);
  // Closing inside the action lets the next dialog open with Name still
  // disabled and the previous preference. Wait for the refreshed form.
  useEffect(() => {
    if (!pending && created.current) {
      created.current = false;
      if (state.openingNotice) announce(state.openingNotice);
      onCreated?.();
    }
  }, [pending, state, onCreated, announce]);
  useEffect(() => () => onPendingChange?.(false), [onPendingChange]);
  const preparedLimit = `All ${MAX_PREPARED_ROOMS} upcoming slots are in use. Open or delete an upcoming room first`;
  const order = defaultIntent === "prepare" ? ["prepare", "open"] as const : ["open", "prepare"] as const;
  const button = (mode: "open" | "prepare") => <Btn key={mode} type="submit" data-intent={mode} formNoValidate={mode === "open"}
    variant={mode === defaultIntent ? "primary" : "ghost"} tap
    disabled={pending || unavailable(mode)}
    aria-describedby={unavailable(mode) ? `${reasonId}-${mode}` : undefined}>
    {mode === "open" ? "Open now" : "Save as upcoming"}
  </Btn>;

  return (
    <Field as="form" id="open-room" aria-label={ROOM_LABELS.newRoom} action={formAction} inline stacked
      onKeyDown={(event) => {
        if (enterBlocked && event.key === "Enter" && (event.target as HTMLElement).tagName === "INPUT") event.preventDefault();
      }}
      onSubmitCapture={(event) => {
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const chosenIntent = submitter?.getAttribute("data-intent");
        if (intent.current) intent.current.value = chosenIntent === "prepare" || chosenIntent === "open" ? chosenIntent : defaultIntent;
      }}
      input={<>
        <input ref={intent} type="hidden" name="intent" defaultValue={defaultIntent} />
        <input type="hidden" name={ORGANIZATION_FIELD} value={boundOrganization} />
        <input type="hidden" name="startsTz" value="" />
        <input type="hidden" name="moderated-present" value="1" />
        <input type="hidden" name="moderation" value={moderation} />
        {leanCoffee && voteLimit === String(LEAN_COFFEE.votes) && questionMinutes === String(LEAN_COFFEE.minutes) &&
          <PanelNote>Set up for Lean Coffee: {voteLimit} votes each, {questionMinutes} minutes a topic.</PanelNote>}
        <FieldGroup label="Name">
          <FieldLine name="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_ROOM_NAME}
            placeholder="Name this room" aria-label="Room name" disabled={pending} data-overlay-autofocus="" />
        </FieldGroup>
        <FieldDateTime label="Starts (optional)" name="startsAt" value={startsAt} onChange={(e) => setStartsAt(e.target.value)}
          disabled={pending}
          hint={preparedDisabled ? "A start time needs Save as upcoming."
            : UPCOMING_HINT} />
        <span className="field__hint">{activeRoomAllowance(limit)} {ACTIVE_ROOM_DEFINITION}</span>
        <div className="field__group">
          <Label>Moderation</Label>
          {/* Same three sentences as the room's own console, from one module.
              Here they matter more: this is where most hosts meet the choice,
              once, before a room has ever had a question in it. */}
          <Choices label="Moderation mode">
            {MODERATION_CHOICES.map(choice => <Choice key={choice.mode}
              selected={moderation === choice.mode}
              title={choice.title}
              hint={choice.hint}
              badge={"badge" in choice ? choice.badge : undefined}
              more={"more" in choice ? <ChoiceMore title={choice.more.title}>
                {choice.more.body.map(line => <p key={line}>{line}</p>)}
              </ChoiceMore> : undefined}
              disabled={pending}
              onClick={() => setModeration(choice.mode)} />)}
          </Choices>
        </div>
        {lastAnswersByEmail !== undefined && <AnswersByEmailCheck
          checked={emailDraft ?? lastAnswersByEmail} disabled={pending} onChange={setEmailDraft} />}
        <DiscussionField setting="vote_limit" value={voteLimit} disabled={pending} onChange={setVoteLimit} />
        <DiscussionField setting="question_minutes" value={questionMinutes} disabled={pending} onChange={setQuestionMinutes} />
      </>}
      send={<Cluster>
        {/* Native Enter submission follows the first button, so its order and
            emphasis change together. Both choices keep their own quota. The
            available actions come first and Cancel after them; a refused one
            sits last, its reason beside it rather than under Cancel. */}
        {order.filter(mode => !unavailable(mode)).map(button)}
        {onClose && <Btn type="button" variant="ghost" tap disabled={pending} onClick={onClose}>Cancel</Btn>}
        {order.filter(unavailable).map(mode => <Cluster key={mode}>
          {button(mode)}
          <span className="field__hint" id={`${reasonId}-${mode}`}>{preparedLimit}.</span>
        </Cluster>)}
      </Cluster>}
      meta={<>
        {pending && <span role="status">Saving room…</span>}
        {state.error && <ActiveRoomNotice error={state.error} rooms={state.activeRooms} pending={pending} onRelease="submit" />}
      </>}
    />
  );
}
