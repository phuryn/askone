import { createClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BRAND_PRESETS } from "@/lib/brand-scale";
import { entitlementsFrom, FREE } from "@/lib/plan";
import { brandedRoomCounts, memberBrand, newestOpenBrandRoom, workspaceBrand } from "@/lib/workspace-brand";

const fetchRoom = vi.hoisted(() => vi.fn<typeof fetch>());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({
  db: () => createClient("https://supabase.test", "test-key", {
    auth: { persistSession: false },
    global: { fetch: fetchRoom },
  }),
}));

const workspace = { id: "workspace-a", kind: "organization" as const, clerk_org_id: "org-a" };
const caller = { userId: "user-a", orgId: "org-a", orgRole: "org:admin" };
const premium = entitlementsFrom(feature => feature === "branding");

afterEach(() => {
  vi.unstubAllEnvs();
  fetchRoom.mockReset();
});

describe("the active organization's member palette", () => {
  it("uses each active organization for the same admin and refuses a mismatched workspace", async () => {
    const other = { ...workspace, id: "workspace-b", clerk_org_id: "org-b" };
    const switched = { ...caller, orgId: "org-b" };
    fetchRoom.mockImplementation(async input => {
      const { pathname, searchParams } = new URL(String(input));
      expect(pathname).toBe("/rest/v1/workspace_brand");
      const scope = searchParams.get("workspace_id");
      expect(["eq.workspace-a", "eq.workspace-b"]).toContain(scope);
      return Response.json([{ scheme: scope === "eq.workspace-a" ? "lake" : "grape", color: null }]);
    });

    expect(await memberBrand(workspace, caller, premium)).toMatchObject({ input: BRAND_PRESETS.lake });
    expect(await memberBrand(other, switched, premium)).toMatchObject({ input: BRAND_PRESETS.grape });
    await expect(memberBrand(workspace, switched, premium)).rejects.toThrow("Not allowed");
    await expect(memberBrand(other, caller, premium)).rejects.toThrow("Not allowed");
    expect(fetchRoom).toHaveBeenCalledTimes(2);
  });

  it("applies the palette for moderators who cannot read the branding settings", async () => {
    const moderator = { ...caller, orgRole: "org:moderator" };
    fetchRoom.mockResolvedValueOnce(Response.json([{ scheme: "lagoon", color: null }]));
    expect(await memberBrand(workspace, moderator, premium)).toMatchObject({ input: BRAND_PRESETS.lagoon });
    await expect(workspaceBrand(workspace, moderator)).rejects.toThrow("Not allowed");
    expect(fetchRoom).toHaveBeenCalledTimes(1);
  });

  it("skips the choice lookup on Free and stops applying a saved choice after a downgrade", async () => {
    expect(await memberBrand(workspace, caller, FREE)).toBeNull();
    expect(fetchRoom).not.toHaveBeenCalled();
    fetchRoom.mockResolvedValueOnce(Response.json([{ scheme: "custom", color: "#FFD400" }]));
    expect(await memberBrand(workspace, caller, premium)).toMatchObject({ input: "#FFD400" });
    expect(await memberBrand(workspace, caller, FREE)).toBeNull();
    expect(fetchRoom).toHaveBeenCalledTimes(1);
  });

  it.each([[], [{ scheme: "askone", color: null }], [{ scheme: "custom", color: "invalid" }]].map(rows => ({ rows })))(
    "uses AskOne when there is no usable choice ($rows)", async ({ rows }) => {
      fetchRoom.mockResolvedValueOnce(Response.json(rows));
      expect(await memberBrand(workspace, caller, premium)).toBeNull();
    },
  );
});

describe("workspace branding room summary", () => {
  it("counts unstamped closed rooms while keeping the downgrade count scoped to open and prepared rooms", async () => {
    vi.stubEnv("DEMO_ROOM_CODE", "DEM001");
    fetchRoom.mockImplementation(async (input, init) => {
      const { pathname, searchParams } = new URL(String(input));
      expect(pathname).toBe("/rest/v1/rooms");
      expect(searchParams.get("workspace_id")).toBe("eq.workspace-a");
      expect(searchParams.get("code")).toBe("neq.DEM001");
      expect(init?.method).toBe("HEAD");

      const status = searchParams.get("status");
      const branded = searchParams.get("branding_enabled") === "eq.true";
      if (branded && status !== "eq.closed") expect(status).toBe("in.(open,prepared)");
      const count = branded ? (status === "eq.closed" ? 1 : 0) : (status === null ? 3 : 2);
      return new Response(null, { headers: { "content-range": `*/${count}` } });
    });

    expect(await brandedRoomCounts(workspace, caller)).toMatchObject({
      active: 0, unstamped: 3, hadBrandedRooms: true,
    });
  });

  it("asks for the newest open room in the same workspace and skips the demo", async () => {
    vi.stubEnv("DEMO_ROOM_CODE", "DEM001");
    fetchRoom.mockImplementation(async input => {
      const { searchParams } = new URL(String(input));
      expect(Object.fromEntries(searchParams)).toEqual({
        select: "code", workspace_id: "eq.workspace-a", status: "eq.open", code: "neq.DEM001",
        order: "opened_at.desc,id.desc", limit: "1",
      });
      return Response.json([{ code: "ABC123" }]);
    });
    expect(await newestOpenBrandRoom(workspace, caller)).toBe("ABC123");
    fetchRoom.mockResolvedValueOnce(Response.json([]));
    expect(await newestOpenBrandRoom(workspace, caller)).toBeNull();
  });

  it("refuses room counts and a preview room outside the caller's workspace", async () => {
    const foreign = { ...caller, orgId: "org-b" };
    await expect(brandedRoomCounts(workspace, foreign)).rejects.toThrow("Not allowed");
    await expect(newestOpenBrandRoom(workspace, foreign)).rejects.toThrow("Not allowed");
    expect(fetchRoom).not.toHaveBeenCalled();
  });
});
