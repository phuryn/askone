import { Card, Cards, LanderHead, LanderSection } from "@/components/kit";
import { PREMIUM_BRANDING_OFFER } from "@/lib/branding";
import { FREE, PREMIUM } from "@/lib/plan";
import { ACTIVE_ROOM_DEFINITION } from "@/lib/room-schedule";

export function activeRooms(limit: number) {
  return `${limit} active ${limit === 1 ? "room" : "rooms"}`;
}

/** A scheduled session can start while the room is still open. */
export function ParticipantLimitOnUpgrade() {
  return (
    <>
      A room keeps the participant limit of the plan you had when it opened. If you upgrade from{" "}
      {FREE.planName}, the limit stays at {FREE.participantCap.toLocaleString("en-US")} until you
      reopen the room or its next scheduled session starts.
    </>
  );
}

/** The limits in one line, for the landing's fine print: with Clerk's script
 *  blocked, the landing still states each plan's limits. */
export function PlanLimits() {
  return (
    <>
      {FREE.planName}: {activeRooms(FREE.activeRoomLimit)} and {FREE.participantCap.toLocaleString("en-US")} participants
      per room. {PREMIUM.planName}: up to {activeRooms(PREMIUM.activeRoomLimit)} and{" "}
      {PREMIUM.participantCap.toLocaleString("en-US")} participants per room.
    </>
  );
}

/** These answers carry the offer in the first HTML. Clerk supplies the prices in the browser. */
export function PlanQuestions() {
  return (
    <LanderSection id="pricing-questions">
      <LanderHead>Questions about the plans</LanderHead>
      <Cards columns={2}>
        <Card title={`What can I do on ${FREE.planName}?`}>
          {FREE.planName} includes Q&amp;A, surveys and the projector. Moderation is optional,
          and you can invite moderators. Every plan includes AI moderation within fair use.
          In {FREE.planName} rooms, your audience sees an AskOne invitation.
        </Card>
        <Card title={`What does ${PREMIUM.planName} add?`}>
          You get the same features and more capacity. You can use {PREMIUM_BRANDING_OFFER}.
          Rooms you open on {PREMIUM.planName} show no AskOne invitations.
        </Card>
        <Card title="How many rooms can I run at once?">
          {ACTIVE_ROOM_DEFINITION} You can have {activeRooms(FREE.activeRoomLimit)} at a time on{" "}
          {FREE.planName} and up to {PREMIUM.activeRoomLimit} on {PREMIUM.planName}.
        </Card>
        <Card title="What if I upgrade while a room is open?">
          <ParticipantLimitOnUpgrade />
        </Card>
        <Card title="Do rooms share a participant limit?">
          No. Each room has its own participant limit of {FREE.participantCap.toLocaleString("en-US")} on{" "}
          {FREE.planName} or {PREMIUM.participantCap.toLocaleString("en-US")} on {PREMIUM.planName}.
          There’s no monthly pool and no monthly reset.
        </Card>
        <Card title="Do we pay per presenter?">
          No. One plan covers your whole organization.
        </Card>
      </Cards>
    </LanderSection>
  );
}
