import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Real Server Actions, validation, permission checks and time conversion.
// Fake database, verified caller, cookie adapter, Origin, cache and mail; SQL
// atomicity/admission are covered by integration/prepared-rooms.test.ts.
const mocks = vi.hoisted(() => ({
  follows: "on",
  rpc: vi.fn(), resolve: vi.fn(), current: vi.fn(), limit: vi.fn(), origin: vi.fn(),
  revalidate: vi.fn(), visitor: vi.fn(), deliver: vi.fn(), remind: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({ env: () => ({ ANSWER_FOLLOWS: mocks.follows }) }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => { throw new Error("redirect"); }),
  notFound: vi.fn(() => { throw new Error("not-found"); }),
}));
vi.mock("@/lib/request", () => ({ assertSameOrigin: mocks.origin }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/rooms", () => ({ resolveRoom: mocks.resolve, resolveRoomById: mocks.resolve, currentWorkspace: mocks.current }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.limit }));
vi.mock("@/lib/close-email", () => ({ deliverCloseEmail: mocks.deliver, recipientHash: () => "recipient-hash" }));
vi.mock("@/lib/answer-mail/closing-notice", () => ({ sendClosingNotice: mocks.remind }));
vi.mock("@/lib/mail", () => ({ emailConfigured: vi.fn(() => true) }));
vi.mock("@/lib/visitor", () => ({
  requireVisitor: mocks.visitor, prepareVisitor: vi.fn(),
  CookiesRequired: class extends Error {}, ParticipantBanned: class extends Error {},
  RoomFull: class extends Error {}, RoomNotOpen: class extends Error {},
}));

import { duplicateRoom, reopenRoom, askQuestion, closeRoom, deletePreparedRoom, openPreparedRoom, openRoom,
  moveQuestionToCurrentSession, saveNextSession, setDisplayName, setVote, updateRoomName } from "@/app/actions";
import { retryCloseEmail } from "@/app/email-actions";
import { emailConfigured } from "@/lib/mail";
import { MAX_PREPARED_ROOMS } from "@/lib/limits";
import { ORGANIZATION_CHANGED_ERROR, ORGANIZATION_FIELD } from "@/lib/organization-binding";
import { FREE, PREMIUM } from "@/lib/plan";

const roomId = "00000000-0000-4000-8000-000000000001";
const requestId = "00000000-0000-4000-8000-000000000002";
const workspace = { id: "workspace-a", kind: "organization", clerk_org_id: "org-a" };
const caller = { userId: "user-a", orgId: "org-a", orgRole: "org:admin" };
const room = { id: roomId, code: "ABC123", status: "prepared", starts_at: null, starts_tz: null };
const input = { startsAt: "2026-09-23T18:00", startsTz: "Europe/Warsaw" };
const expected = { startsAt: "2026-10-25T01:30:00Z", startsTz: input.startsTz, repeat: "none", autoOpen: true, carryOver: false } as const;
function form(values: Record<string, string> = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({ roomId, requestId, intent: "prepare", name: "Workshop", "moderated-present": "1", moderated: "on", [ORGANIZATION_FIELD]: "org-a", ...values })) data.set(key, value);
  return data;
}
const lifecycle = [
  ["duplicate", () => duplicateRoom(form())],
  ["open prepared", () => openPreparedRoom(form())],
  ["delete prepared", () => deletePreparedRoom(form())],
] as const;

beforeEach(() => {
  mocks.follows = "on";
  vi.stubEnv("DEMO_ROOM_CODE", "");
  vi.clearAllMocks();
  mocks.rpc.mockResolvedValue({ error: null });
  mocks.resolve.mockResolvedValue({ room, workspace });
  mocks.current.mockResolvedValue({ workspace, caller, entitlements: FREE });
  mocks.limit.mockResolvedValue(null);
  mocks.origin.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("refusing a new active room without losing the holding rooms", () => {
  const details = JSON.stringify([
    { code: "ABC234", name: "Live", is_open: true, opens_at: null, zone: null },
    { code: "BCD234", name: "Weekly", is_open: true, opens_at: "2027-01-11T09:00:00+00:00", zone: "Europe/Warsaw" },
    { code: "CDE234", name: "Next", is_open: false, opens_at: "2027-01-12T09:00:00+00:00", zone: "UTC" },
  ]);
  it.each([
    ["create open", () => openRoom({}, form({ intent: "open" }))],
    ["prepare with a start", () => openRoom({}, form(input))],
    ["open prepared", () => openPreparedRoom(form())],
    ["reopen", () => reopenRoom({}, form())],
    ["schedule", () => saveNextSession(room.code, { organization: "org-a",
      schedule: { ...input, autoOpen: true }, expected: { ...expected, startsAt: null, startsTz: null, autoOpen: false } })],
  ] as const)("returns each room once for %s", async (intent, action) => {
    if (intent === "reopen") mocks.resolve.mockResolvedValue({ room: { ...room, status: "closed" }, workspace });
    mocks.rpc.mockResolvedValue({ error: { message: "room_limit_reached", details } });
    const refusal = await action();
    expect(refusal).toMatchObject({
      error: "Your plan allows 3 active rooms at a time. To free a slot, make one of your active rooms inactive: close it if it’s open, and "
        + "if it’s set to open by itself, turn off “Open the room by itself at this time” under Next session or remove its schedule. "
        + "A live room set to open by itself needs both.",
      activeRooms: [
        { code: "ABC234", name: "Live", state: "open" },
        { code: "BCD234", name: "Weekly", state: expect.stringMatching(/^open · opens by itself on .*Europe\/Warsaw/) },
        { code: "CDE234", name: "Next", state: expect.stringMatching(/^opens by itself on .*UTC/) },
      ],
    });
    const offered = "activeRooms" in refusal ? refusal.activeRooms?.filter(room => room.reservation) : [];
    expect(offered?.map(room => room.code)).toEqual(["open prepared", "create open"].includes(intent) ? ["CDE234"] : []);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  const choice = { organization: "org-a", code: "CDE234", start: "2027-01-20T10:00:00Z", zone: "UTC" };
  const reservation = JSON.stringify(choice);
  it.each(["prepared", "create"])("retries %s in one call and names both rooms without a deletion date", async intent => {
    mocks.rpc.mockResolvedValue({ error: null, data: [{ opened_code: room.code, opened_name: "Workshop",
      released_code: choice.code, released_name: "Next", release_zone: "UTC", deletion_at: "2027-02-19T10:00:00Z" }] });
    const data = form({ intent: "open", reservation });
    const result = intent === "prepared" ? await openPreparedRoom(data) : await openRoom({}, data);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("open_using_reservation", expect.objectContaining({
      p_workspace_id: workspace.id, p_release_code: choice.code, p_expected_start: choice.start, p_expected_zone: choice.zone,
      p_open_limit: 3, p_participant_cap: FREE.participantCap, p_branding: false,
      ...(intent === "prepared" ? { p_room_id: roomId } : { p_name: "Workshop", p_request_id: requestId }),
    }));
    expect(result).toMatchObject({
      openingNotice: expect.stringMatching(/Workshop.*ABC123.*Next.*CDE234.*no longer opens by itself.*date is unchanged. Turn opening by itself back on under Next session/),
    });
    expect(result).not.toMatchObject({ openingNotice: expect.stringMatching(/delet|19 February/i) });
    for (const code of [choice.code, room.code]) expect(mocks.revalidate).toHaveBeenCalledWith("/rooms/" + code);
  });
  it("refuses a stale or malformed choice, a different organization and a switch to Save as upcoming", async () => {
    const changed = { error: expect.stringContaining("schedule changed") };
    for (const value of ["broken", JSON.stringify({ ...choice, organization: "org-b" })]) {
      expect(await openPreparedRoom(form({ reservation: value }))).toEqual(changed);
      expect(await openRoom({}, form({ intent: "open", reservation: value }))).toEqual(changed);
    }
    const duplicate = form({ reservation });
    duplicate.append("reservation", reservation);
    expect(await openPreparedRoom(duplicate)).toEqual(changed);
    expect(await openRoom({}, form({ reservation }))).toEqual(changed);
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValue({ error: { message: "reservation_changed" } });
    expect(await openPreparedRoom(form({ reservation }))).toEqual(changed);
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it.each(["turn off", "remove"])("omits the deletion date after %s", async action => {
    vi.useFakeTimers().setSystemTime(new Date("2027-01-10T10:00:00Z"));
    const closed = { ...room, status: "closed", closed_at: "2026-12-01T10:00:00Z", starts_at: choice.start,
      starts_tz: choice.zone, schedule_auto_open: true, purge_after: "2027-02-19T10:00:00Z" };
    mocks.resolve.mockResolvedValue({ room: closed, workspace });
    mocks.rpc.mockResolvedValue({ data: { ...closed, schedule_auto_open: false,
      starts_at: action === "remove" ? null : choice.start, starts_tz: action === "remove" ? null : choice.zone } });
    expect(await saveNextSession(room.code, { organization: "org-a",
      expected: { ...expected, startsAt: choice.start, startsTz: choice.zone },
      schedule: action === "remove" ? null : { startsAt: "2027-01-20T10:00", startsTz: choice.zone, autoOpen: false },
    })).toEqual({ ok: true });
  });
});

describe("moving an Earlier question", () => {
  const questionId = "00000000-0000-4000-8000-000000000003";
  const move = (organization = "org-a") => moveQuestionToCurrentSession(room.code, { organization, questionId });

  it.each(["org:moderator", "org:admin"])("passes only authorized IDs and refreshes the room for %s", async orgRole => {
    mocks.current.mockResolvedValue({ workspace, caller: { ...caller, orgRole } });
    mocks.resolve.mockResolvedValue({ room: { ...room, status: "open" }, workspace });
    expect(await move()).toEqual({ ok: true });
    expect(mocks.origin).toHaveBeenCalledOnce();
    expect(mocks.resolve).toHaveBeenCalledWith(room.code);
    expect(mocks.limit).toHaveBeenCalledExactlyOnceWith(workspace.id, caller.userId, "moderate", 120);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("move_question_to_current_session", {
      p_room_id: room.id, p_workspace_id: workspace.id, p_question_id: questionId,
    });
    expect(mocks.revalidate).toHaveBeenCalledWith("/rooms/ABC123");
  });

  it("refuses a stale tab, an unauthorized role and an anonymous workspace before spending the budget", async () => {
    expect(await move("org-b")).toEqual({ error: ORGANIZATION_CHANGED_ERROR });
    expect(await move("")).toEqual({ error: ORGANIZATION_CHANGED_ERROR });
    mocks.current.mockResolvedValueOnce({ workspace, caller: { ...caller, orgRole: "org:member" } });
    await expect(move()).rejects.toThrow("not-found");
    mocks.resolve.mockResolvedValue({ room, workspace: { kind: "zoom", clerk_org_id: null } });
    await expect(move()).rejects.toThrow("not-found");
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("one room creation action", () => {
  it("returns the time-passed refusal to New room without retrying or refreshing Rooms", async () => {
    mocks.rpc.mockResolvedValueOnce({ error: { code: "PT400", message: "schedule_time_passed" } });
    expect(await openRoom({}, form(input))).toEqual({ error: "That time has passed. Choose a later time, or use Open now." });
    expect(mocks.rpc).toHaveBeenCalledOnce();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it.each(["open", "prepare"])("passes explicit on and off for %s but ignores a hidden or forged choice", async intent => {
    for (const answersByEmail of ["on", "off"]) {
      expect(await openRoom({}, form({ intent, answersByEmail }))).toEqual({});
      expect(mocks.rpc).toHaveBeenLastCalledWith(intent === "prepare" ? "prepare_room_with_cap" : "open_room", expect.objectContaining({ p_answers_by_email: answersByEmail === "on" }));
    }
    expect(await openRoom({}, form({ intent, answersByEmail: "maybe" }))).toHaveProperty("error");
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    mocks.follows = "off";
    expect(await openRoom({}, form({ intent, answersByEmail: "on" }))).toEqual({});
    expect(mocks.rpc.mock.calls.at(-1)![1]).not.toHaveProperty("p_answers_by_email");
  });

  it("prepares with an explicit 20-room allowance and canonical schedule, stamping the participant cap", async () => {
    expect(MAX_PREPARED_ROOMS).toBe(20);
    expect(await openRoom({}, form({ startsAt: "2026-03-29T02:30", startsTz: "europe/warsaw", workspaceId: "forged-workspace" }))).toEqual({});
    expect(mocks.rpc).toHaveBeenCalledWith("prepare_room_with_cap", {
      p_workspace_id: workspace.id, p_code: expect.any(String), p_name: "Workshop", p_moderated: true,
      p_moderation: "manual", p_ai_allowance: undefined,
      p_request_id: requestId, p_prepared_limit: 20, p_active_limit: 3, p_branding: false, p_participant_cap: 100,
      p_starts_at: "2026-03-29T01:30:00.000Z", p_starts_tz: "Europe/Warsaw",
    });
    expect(mocks.visitor).not.toHaveBeenCalled();
  });

  it("opens now with the session allowances and ignores even invalid Starts", async () => {
    mocks.current.mockResolvedValue({ workspace, caller, entitlements: PREMIUM });
    expect(await openRoom({}, form({ intent: "open", startsAt: "unfinished", startsTz: "invalid" }))).toEqual({});
    expect(mocks.rpc).toHaveBeenCalledWith("open_room", {
      p_workspace_id: workspace.id, p_code: expect.any(String), p_name: "Workshop", p_moderated: true,
      p_moderation: "manual", p_ai_allowance: undefined,
      p_request_id: requestId, p_participant_cap: 1000, p_open_limit: 10, p_branding: true,
    });
  });

  it("uses the same request UUID on code collision and a later uncertain retry", async () => {
    mocks.rpc.mockResolvedValueOnce({ error: { message: "rooms_code_key" } })
      .mockRejectedValueOnce(new Error("connection lost"))
      .mockResolvedValueOnce({ data: { status: "closed" }, error: null });
    const data = form({ startsAt: input.startsAt, startsTz: input.startsTz });
    await expect(openRoom({}, data)).rejects.toThrow("connection lost");
    expect(await openRoom({}, data)).toEqual({});
    expect(mocks.rpc).toHaveBeenCalledTimes(3);
    for (const [rpc, args] of mocks.rpc.mock.calls) {
      expect(rpc).toBe("prepare_room_with_cap");
      expect(args).toMatchObject({ p_request_id: requestId, p_name: "Workshop", p_starts_at: "2026-09-23T16:00:00.000Z" });
    }
  });

  it("keeps an unnamed creation payload unchanged across midnight", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-09-16T23:59:59Z"));
    await openRoom({}, form({ name: "" }));
    vi.setSystemTime(new Date("2026-09-17T00:00:01Z"));
    await openRoom({}, form({ name: "" }));
    expect(mocks.rpc.mock.calls.map(([, args]) => args.p_name)).toEqual(["Q&A", "Q&A"]);
    expect(mocks.rpc.mock.calls.map(([, args]) => args.p_request_id)).toEqual([requestId, requestId]);
  });

  it.each([
    ["prepared_room_limit_reached", "20 upcoming rooms"],
    ["room_limit_reached", "Your plan allows 3 active rooms"],
    ["request_conflict", "retry differs"],
  ])("returns actionable creation error %s", async (message, expected) => {
    mocks.rpc.mockResolvedValue({ error: { message } });
    expect((await openRoom({}, form())).error).toContain(expected);
  });

  it.each<Record<string, string>>([
    { startsAt: "2026-02-30T12:00", startsTz: "UTC" },
    { startsAt: "2026-09-16T12:00", startsTz: "Unknown/Zone" },
    { requestId: "bad-request-id" }, { intent: "unknown" }, { name: "x".repeat(81) },
  ])("refuses invalid creation inputs before an RPC: %j", async values => {
    expect((await openRoom({}, form(values))).error).toBeTruthy();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("preserves plain text and the unchecked moderation setting", async () => {
    const data = form({ name: "<script>alert(1)</script>" }); data.delete("moderated");
    await openRoom({}, data);
    expect(mocks.rpc.mock.calls[0][1]).toMatchObject({ p_name: "<script>alert(1)</script>", p_moderated: false });
  });

  it("refuses a forged owning workspace and a matching-org moderator before creation", async () => {
    for (const identity of [{ ...caller, orgId: "org-b" }, { ...caller, orgRole: "org:moderator" }]) {
      mocks.current.mockResolvedValue({ workspace, caller: identity, entitlements: FREE });
      await expect(openRoom({}, form())).rejects.toThrow("Not allowed");
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.limit).not.toHaveBeenCalled();
  });

  it("refuses mismatched, missing or malformed organization on open and prepare without calling any room RPC", async () => {
    for (const intent of ["open", "prepare"] as const) {
      const missing = form({ intent });
      missing.delete(ORGANIZATION_FIELD);
      const fileForm = form({ intent });
      fileForm.set(ORGANIZATION_FIELD, new File(["org-a"], "org.txt"));
      const duplicate = form({ intent });
      duplicate.append(ORGANIZATION_FIELD, "org-b");
      const badForms: FormData[] = [
        form({ intent, [ORGANIZATION_FIELD]: "org-b" }),
        missing,
        form({ intent, [ORGANIZATION_FIELD]: "" }),
        fileForm,
        duplicate,
        undefined as unknown as FormData,
      ];
      for (const input of badForms) {
        expect(await openRoom({}, input)).toEqual({ error: ORGANIZATION_CHANGED_ERROR });
      }
    }
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("checks Origin and sign-in first, then returns organization-changed for a stale tab even when the new role is moderator", async () => {
    mocks.origin.mockRejectedValueOnce(new Error("bad-origin"));
    await expect(openRoom({}, form({ [ORGANIZATION_FIELD]: "org-b" }))).rejects.toThrow("bad-origin");
    expect(mocks.current).not.toHaveBeenCalled();

    mocks.current.mockResolvedValueOnce(null);
    await expect(openRoom({}, form({ [ORGANIZATION_FIELD]: "org-b" }))).rejects.toThrow("redirect");

    mocks.current.mockResolvedValue({
      workspace: { id: "workspace-b", kind: "organization", clerk_org_id: "org-b" },
      caller: { userId: "user-a", orgId: "org-b", orgRole: "org:moderator" },
      entitlements: FREE,
    });
    for (const intent of ["open", "prepare"] as const) {
      expect(await openRoom({}, form({ intent, [ORGANIZATION_FIELD]: "org-a" }))).toEqual({ error: ORGANIZATION_CHANGED_ERROR });
    }
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("prepared lifecycle action boundaries", () => {
  it.each(lifecycle)("%s uses the same 404 for missing and foreign rooms", async (_name, action) => {
    mocks.current.mockResolvedValue({ workspace: { ...workspace, clerk_org_id: "org-b" }, caller: { ...caller, orgId: "org-b" }, entitlements: PREMIUM });
    await expect(action()).rejects.toThrow("not-found");
    mocks.resolve.mockResolvedValue(null);
    await expect(action()).rejects.toThrow("not-found");
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.limit).not.toHaveBeenCalled();
  });

  it.each(lifecycle)("%s requires room:manage, not moderation", async (_name, action) => {
    mocks.current.mockResolvedValue({ workspace, caller: { ...caller, orgRole: "org:moderator" }, entitlements: PREMIUM });
    await expect(action()).rejects.toThrow("not-found");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each(lifecycle)("%s checks Origin and the shared authorized room bucket", async (_name, action) => {
    mocks.origin.mockRejectedValueOnce(new Error("bad-origin"));
    await expect(action()).rejects.toThrow("bad-origin");
    expect(mocks.resolve).not.toHaveBeenCalled();
    mocks.limit.mockResolvedValue({ error: "Wait", retryAfter: 15 });
    expect(await action()).toEqual({ error: "Wait", retryAfter: 15 });
    expect(mocks.limit).toHaveBeenCalledWith(workspace.id, caller.userId, "room", 30);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("opens using the entitlement at first opening and revalidates every room surface", async () => {
    mocks.current.mockResolvedValue({ workspace, caller, entitlements: PREMIUM });
    expect(await openPreparedRoom(form())).toEqual({ ok: true });
    expect(mocks.rpc).toHaveBeenCalledWith("open_prepared_room", { p_room_id: roomId, p_participant_cap: 1000, p_open_limit: 10, p_branding: true });
    expect(mocks.revalidate.mock.calls.map(([path]) => path)).toEqual(["/rooms", "/rooms/ABC123", "/r/ABC123", "/r/ABC123/projector"]);
  });

  it("keeps the configured demo unstamped when first opened or reopened on Premium", async () => {
    vi.stubEnv("DEMO_ROOM_CODE", room.code);
    mocks.current.mockResolvedValue({ workspace, caller, entitlements: PREMIUM });

    expect(await openPreparedRoom(form())).toEqual({ ok: true });
    expect(mocks.rpc).toHaveBeenLastCalledWith("open_prepared_room", expect.objectContaining({ p_branding: false }));
    mocks.resolve.mockResolvedValue({ room: { ...room, status: "closed" }, workspace });
    expect(await reopenRoom({}, form())).toEqual({});
    expect(mocks.rpc).toHaveBeenLastCalledWith("reopen_room", expect.objectContaining({ p_branding: false }));
  });

  it("renames a prepared room without writing any schedule or moderation fields", async () => {
    const later = "2026-10-25T01:30:00+00:00";
    mocks.resolve.mockResolvedValue({ room: { ...room, starts_at: later, starts_tz: "Europe/Warsaw" }, workspace });
    expect(await updateRoomName("ABC123", "Renamed")).toEqual({ ok: true });
    expect(mocks.rpc).toHaveBeenCalledWith("update_room_name", { p_room_id: roomId, p_name: "Renamed" });
  });

  it("converts an edited repeated time compatibly and clears both schedule fields together", async () => {
    mocks.resolve.mockResolvedValue({ room: { ...room, starts_at: "2026-10-25T01:30:00Z", starts_tz: "Europe/Warsaw" }, workspace });
    await saveNextSession("ABC123", { organization: "org-a", expected,
      schedule: { startsAt: "2026-10-25T02:45", startsTz: "UTC" } });
    expect(mocks.rpc.mock.calls[0][1]).toMatchObject({ p_starts_at: "2026-10-25T00:45:00.000Z", p_starts_tz: "Europe/Warsaw" });
    await saveNextSession("ABC123", { organization: "org-a", expected, schedule: null });
    expect(mocks.rpc.mock.calls[1][1]).toMatchObject({ p_starts_at: undefined, p_starts_tz: undefined, p_expected: expected });
  });

  it("preserves the later repeated-hour occurrence when changing only the repeat", async () => {
    const later = "2026-10-25T01:30:00+00:00";
    mocks.resolve.mockResolvedValue({ room: { ...room, starts_at: later, starts_tz: input.startsTz }, workspace });
    expect(await saveNextSession("ABC123", { organization: "org-a", expected: { ...expected, startsAt: later },
      schedule: { ...input, startsAt: "2026-10-25T02:30", repeat: "2weeks" } })).toEqual({ ok: true });
    expect(mocks.rpc).toHaveBeenCalledWith("save_room_schedule", {
      p_expected: { ...expected, startsAt: later }, p_active_limit: 3,
      p_room_id: roomId, p_workspace_id: workspace.id, p_demo_code: "",
      p_starts_at: later, p_starts_tz: input.startsTz, p_repeat: "2weeks",
      p_auto_open: undefined, p_carry_over: undefined,
    });
  });

  it.each([input, null])("checks the original schedule even if the room has since advanced", async schedule => {
    mocks.rpc.mockResolvedValueOnce({ error: { message: "schedule_changed" } });
    expect(await saveNextSession("ABC123", { organization: "org-a", schedule, expected }))
      .toMatchObject({ stale: true, error: expect.stringContaining("schedule changed") });
    expect(mocks.rpc).toHaveBeenCalledWith("save_room_schedule", expect.objectContaining({ p_expected: expected }));
  });

  it.each([input, null])("refuses a stale console, foreign room, or moderator on save and remove", async schedule => {
    const request = { organization: "org-a", schedule, expected };
    const other = { ...workspace, id: "workspace-b", clerk_org_id: "org-b" };
    mocks.current.mockResolvedValueOnce({ workspace: other, caller: { ...caller, orgId: "org-b" }, entitlements: FREE });
    expect(await saveNextSession("ABC123", request)).toEqual({ error: ORGANIZATION_CHANGED_ERROR });
    expect(mocks.resolve).not.toHaveBeenCalled();
    mocks.resolve.mockResolvedValueOnce({ room, workspace: other });
    await expect(saveNextSession("ABC123", request)).rejects.toThrow("not-found");
    mocks.current.mockResolvedValueOnce({ workspace, caller: { ...caller, orgRole: "org:moderator" }, entitlements: FREE });
    await expect(saveNextSession("ABC123", request)).rejects.toThrow("not-found");
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each(lifecycle.filter(([name]) => name !== "duplicate"))("%s reports a lifecycle race without throwing the PostgREST 500", async (_name, action) => {
    mocks.rpc.mockResolvedValue({ error: { code: "P0002", message: "room_not_prepared" } });
    expect(await action()).toEqual({ error: "This room is no longer prepared. Refresh to see its current state." });
  });

  it("passes the verified closer and only notice inputs on the winning transition, keeping CSV independent", async () => {
    const receipt = { recipient_hash: "recipient-hash", room_name: "Workshop", closed_at: "2026-12-18T10:00:00Z",
      questions: [{ body: "Private" }] };
    mocks.resolve.mockResolvedValue({ room: { ...room, status: "open" }, workspace });
    for (const did_close of [true, false]) {
      mocks.rpc.mockResolvedValueOnce({ data: [{ did_close, receipt }] });
      expect(await closeRoom(form({ closer: "forged" }))).toEqual({ ok: true });
    }
    expect(mocks.rpc).toHaveBeenCalledWith("close_member_room", {
      p_room_id: roomId, p_workspace_id: workspace.id, p_recipient_hash: "recipient-hash",
    });
    expect(mocks.remind).toHaveBeenCalledExactlyOnceWith({
      workspaceId: workspace.id, roomId, name: receipt.room_name, code: room.code,
      closedAt: receipt.closed_at, closer: caller.userId, hash: receipt.recipient_hash,
    });
    expect(mocks.deliver).toHaveBeenCalledTimes(2);
    expect(mocks.revalidate).toHaveBeenCalledWith("/rooms/ABC123");
  });

  it("a stale Close on a prepared room cannot crash or send a close email", async () => {
    mocks.rpc.mockResolvedValue({ error: { code: "P0002", message: "room_not_open" } });
    expect(await closeRoom(form())).toEqual({ error: "This room hasn’t opened yet." });
    expect(mocks.deliver).not.toHaveBeenCalled();
    expect(mocks.remind).not.toHaveBeenCalled();
  });

  it("a prepared room has no closing email and is not mislabeled open", async () => {
    expect(await retryCloseEmail("ABC123")).toEqual({ error: "This room has no CSV copy of the Q&A for the host." });
    expect(mocks.deliver).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("returns no copy message for a stale retry when delivery is off", async () => {
    vi.mocked(emailConfigured).mockReturnValueOnce(false);
    expect(await retryCloseEmail("ABC123")).toEqual({ message: null });
    expect(mocks.deliver).not.toHaveBeenCalled();
  });

  it("public actions refuse a prepared room without admitting any anonymous identity", async () => {
    for (const action of [() => askQuestion("ABC123", "Can I join?", requestId), () => setVote("ABC123", requestId, true), () => setDisplayName("ABC123", "Visitor")]) {
      expect(await action()).toEqual({ error: "This room hasn’t opened yet." });
    }
    expect(mocks.visitor).not.toHaveBeenCalled();
    expect(mocks.current).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});


describe("room duplication and reopening stamp", () => {
  it("copies only the authorized room, retries code collisions with the same request and maps the allowance", async () => {
    mocks.rpc.mockResolvedValueOnce({ error: { message: "rooms_code_key" } }).mockResolvedValueOnce({ data: { code: "COPY23" }, error: null });
    expect(await duplicateRoom(form({workspaceId:"forged"}))).toEqual({ok:true,code:"COPY23"});
    for (const [name,args] of mocks.rpc.mock.calls) {
      expect(name).toBe("duplicate_room_with_cap");
      expect(args).toMatchObject({p_workspace_id:workspace.id,p_source_room_id:roomId,p_request_id:requestId,p_prepared_limit:20});
    }
    mocks.rpc.mockResolvedValue({error:{message:"prepared_room_limit_reached"}});
    expect(await duplicateRoom(form())).toEqual({error:"You already have 20 upcoming rooms. Open or delete one first."});
  });
  it("passes the current branding and capacity features on reopening", async () => {
    for (const entitlements of [PREMIUM,FREE]) {
      mocks.current.mockResolvedValue({workspace,caller,entitlements});
      expect(await reopenRoom({},form())).toEqual({});
      expect(mocks.rpc).toHaveBeenLastCalledWith("reopen_room",{p_room_id:roomId,p_open_limit:entitlements.activeRoomLimit,
        p_participant_cap:entitlements.participantCap,p_branding:entitlements.branding});
    }
  });

  it.each([FREE, PREMIUM])("stamps $planName branding and cap at prepare and duplicate", async entitlements => {
    mocks.current.mockResolvedValue({ workspace, caller, entitlements });
    expect(await openRoom({}, form())).toEqual({});
    expect(mocks.rpc).toHaveBeenLastCalledWith("prepare_room_with_cap", expect.objectContaining({ p_branding: entitlements.branding, p_participant_cap: entitlements.participantCap }));
    mocks.rpc.mockResolvedValue({ data: { code: "COPY23" }, error: null });
    expect(await duplicateRoom(form())).toEqual({ ok: true, code: "COPY23" });
    expect(mocks.rpc).toHaveBeenLastCalledWith("duplicate_room_with_cap", expect.objectContaining({ p_branding: entitlements.branding, p_participant_cap: entitlements.participantCap }));
  });
});
