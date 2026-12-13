import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ read: undefined as string | undefined, issued: "", rpc: vi.fn(), embed: false }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers(mocks.embed ? { "x-askone-surface": "embed" } : {}), cookies: async () => ({ get: () => mocks.read ? { value: mocks.read } : undefined,
  set: (_name: string, value: string) => { mocks.issued = value; } }) }));
vi.mock("@/lib/env", () => ({ env: () => ({ APP_URL: "https://askone.example", PARTICIPANT_COOKIE_SECRET: "test-cookie-secret".repeat(3) }) }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/demo-config", () => ({ demoRoomCode: () => "DEM000" }));
import { prepareVisitor, requireVisitor, CookiesRequired } from "@/lib/visitor";
beforeEach(() => {
  mocks.read = undefined;
  mocks.issued = "";
  mocks.embed = false;
  mocks.rpc.mockReset().mockResolvedValue({ data: { id: "participant", display_name: null }, error: null });
});
describe("server-side cookie gate", () => {
  it("never creates a participant or completes a write without a returned cookie", async () => {
    await expect(requireVisitor("room")).rejects.toBeInstanceOf(CookiesRequired);
    await prepareVisitor();
    expect(mocks.issued).toBeTruthy(); expect(mocks.rpc).not.toHaveBeenCalled();
    await expect(requireVisitor("room")).rejects.toBeInstanceOf(CookiesRequired);
    mocks.read = mocks.issued;
    expect((await requireVisitor("room")).id).toBe("participant");
    expect(mocks.rpc).toHaveBeenCalledOnce();
  });
  it("rejects a forged cookie before a database request", async () => {
    mocks.read = "forged"; await expect(requireVisitor("room")).rejects.toBeInstanceOf(CookiesRequired);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("forwards the page's variant for two admissions with the same signed cookie", async () => {
    await prepareVisitor();
    mocks.read = mocks.issued;
    const first = await requireVisitor("room-a", "ABC123", "today");
    const second = await requireVisitor("room-b", "ABC456", "plugins");
    expect(second.tokenHash).toBe(first.tokenHash);
    expect(mocks.rpc.mock.calls).toEqual([
      ["join_room_with_offer", { p_room_id: "room-a", p_token_hash: first.tokenHash, p_variant: "today" }],
      ["join_room_with_offer", { p_room_id: "room-b", p_token_hash: first.tokenHash, p_variant: "plugins" }],
    ]);
  });
  it.each([undefined, null, "other", { variant: "today" }, 1])("admits without counting when the page sends %j", async offer => {
    await prepareVisitor();
    mocks.read = mocks.issued;
    const visitor = await requireVisitor("room", "ABC123", offer);
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("join_room", { p_room_id: "room", p_token_hash: visitor.tokenHash });
  });
  it.each([{ code: "DEM000", embed: false }, { code: "ABC123", embed: true }])(
    "admits without counting for $code (embed=$embed)", async ({ code, embed }) => {
      mocks.embed = embed;
      await prepareVisitor();
      mocks.read = mocks.issued;
      const visitor = await requireVisitor("room", code, "today");
      expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("join_room", { p_room_id: "room", p_token_hash: visitor.tokenHash });
    });
});
