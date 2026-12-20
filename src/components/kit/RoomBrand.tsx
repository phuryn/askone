import { roomOfferClickHref, roomOfferHref, type RoomOfferVariant } from "@/lib/room-offer";
import { AudienceAssistantLinks } from "./AssistantLink";
import { Cluster } from "./primitives";

/** The two things that used to share one slot, now separated because they are
 *  not the same object and do not belong in the same place.
 *
 *  A customer's logo is **letterhead**: it says whose room this is, so it sits
 *  above the room's name on both public surfaces (owner decision,
 *  `2026-09-20`). Our own line is an **acquisition footer**: it asks the
 *  audience to go and start their own room, which is a thing to offer on the
 *  way out, never above the name of the room they just joined.
 *
 *  What removes our line is the room's `branded` stamp, not the logo (Phase
 *  014, owner `2026-12-07`): a Premium room with no logo used to show our
 *  offer, because the old test was "no logo". Keeping that in the components
 *  rather than at the call sites is what stops a surface showing both. */

/** The offer, in one wording, because it is one claim on three surfaces — the
 *  phone footer, the wall, and `PlanSummary`, which sells the *absence* of it
 *  as a Premium feature. Two wordings would be two claims and they drift
 *  (`AGENTS.md § 1.6`); the surfaces differ in presentation only, and which
 *  presentation each gets is decided by whether the reader can tap it.
 *  `ROOM_OFFER_APPS` is its sibling: where AskOne runs, said once for the
 *  phone footer (Phase 014; the closed-room card that shared it went in L63). The wall keeps the short
 *  line: it is read from the back of a hall. */
export const ROOM_OFFER = "Create your own room — free";
export const ROOM_OFFER_APPS = "Zoom, Google Meet, Google Slides and ChatGPT";

/** The paid letterhead, above the room's name on both public surfaces. The
 *  caller passes a key only for a branded room. */
export function RoomLogo({ logoKey, wall = false }: { logoKey?: string | null; wall?: boolean }) {
  if (!logoKey) return null;
  return <span className={`room-brand room-brand--head${wall ? " room-brand--wall" : ""}`}>
    {/* Native image: immutable same-origin bytes, no optimizer or remote source.
        First-party on purpose — this renders on an anonymous phone, on a product
        that ships with essential cookies only (`AGENTS.md § 1.3`). */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={`/logos/${logoKey}`} alt="Organization logo" />
  </span>;
}

/** The public acquisition slot. The wall has no clickable or tracked address.
 *  Nothing at all once the room is branded — that is what was paid for.
 *
 *  The phone is design variant B (owner, `2026-09-21`): the same slot and the
 *  same size as the muted sentence it replaces, with **no fill**. What makes it
 *  read as an offer instead of as legal small print is three cheap things — a
 *  hairline above it, the verb in full ink, and the address wearing the accent
 *  as a *link* colour. It stays quiet deliberately: the one amber fill on this
 *  screen is the host's **Ask**, and a second one would compete with the single
 *  control the whole product exists for. Phase 014 adds where AskOne runs,
 *  inside the same link, in the same muted size.
 *
 *  The arrow is the new tab, and the new tab is the point — a visitor part-way
 *  through typing a question must not lose the room to read about us. */
export function RoomBrand({ branded = false, wall = false, preview = false, demo = false, demoDisclosure = false, meeting = false, variant }: {
  branded?: boolean;
  wall?: boolean;
  preview?: boolean;
  demo?: boolean;
  demoDisclosure?: boolean;
  meeting?: boolean;
  variant?: RoomOfferVariant;
}) {
  if (branded) return null;
  if (wall) {
    return <span className="room-brand room-brand--wall">
      <span>{ROOM_OFFER} · <span className="room-brand__address">askone.org</span></span>
    </span>;
  }
  const audienceVariant = meeting || preview || demo ? undefined : variant;
  if (audienceVariant === "plugins") {
    return <span className="room-brand room-brand--cta">
      <span className="room-brand__offer">
        <span className="room-brand__verb">Run your own Q&amp;A from Claude or ChatGPT — free</span>
        <span>Your assistant sets up the room and polls, and recaps the questions.</span>
        <Cluster as="span"><AudienceAssistantLinks placement="footer" /></Cluster>
      </span>
    </span>;
  }
  /* `demo` says this is the demo room, in any state or surface: it keeps the
     short offer, without the works-with line, as it always had. `demoDisclosure`
     is the open, non-embedded demo view: the caller excludes closed rooms
     because their reset returns early, and their ordinary offer needs no
     disclosure. The demo should look like a real room above this footer. The
     landing tells the AI story and the demo's name already names it, so this
     slot does not repeat the screening pitch. Nor does it promise a real room
     keeps its questions: closed rooms are deleted on a schedule. */
  /* `meeting` is the audience view inside the Zoom or Meet panel (owner,
     `2026-10-07`, backlog 16). Zoom's webview opens no new tab, so a link there
     is a control that does nothing; the slot keeps its place and its words and
     gives the address as text, as the wall does, with no arrow promising a tab
     and no anchor to count. An ordinary browser keeps the counted link. The
     page says which it is; nothing here reads the URL. */
  const address = meeting
    ? <span className="room-brand__address">askone.org</span>
    : <span className="room-brand__go">askone.org <span aria-hidden="true">&#8599;</span></span>;
  const offer = demo && demoDisclosure ? <>
    <strong className="room-brand__hook">Like what you see?</strong>
    <span>This demo resets every few hours.</span>
    <span className="room-brand__line"><span className="room-brand__verb">{ROOM_OFFER}</span> · {address}</span>
  </> : <>
    <span className="room-brand__verb">{ROOM_OFFER}</span>
    {!demo && <span>In the browser, {ROOM_OFFER_APPS}</span>}
    {address}
  </>;
  /* `preview` is the admin's logo panel showing what an unbranded room's footer
     holds. It must look identical and must not *be* the link: the whole reason
     this slot is tracked is to count audience clicks, and a host tapping their
     own preview would be one of them. So the same classes, no anchor. */
  return <span className="room-brand room-brand--cta">
    {meeting || preview ? <span className="room-brand__offer">{offer}</span>
      : <a className="room-brand__offer" href={audienceVariant === "today" ? roomOfferClickHref("footer", "askone") : roomOfferHref("footer", demo && demoDisclosure)}
        target="_blank" rel="noopener noreferrer">{offer}</a>}
  </span>;
}
