import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  origin: vi.fn(),
  current: vi.fn(),
  limit: vi.fn(),
  rpc: vi.fn(),
  revalidate: vi.fn(),
  demoCode: "DEMO01" as string | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`redirect:${url}`); },
  notFound: () => { throw new Error("not-found"); },
}));
vi.mock("@/lib/request", () => ({ assertSameOrigin: mocks.origin }));
vi.mock("@/lib/rooms", () => ({ currentWorkspace: mocks.current }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.limit }));
vi.mock("@/lib/db", () => ({ db: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/demo-config", () => ({ demoRoomCode: () => mocks.demoCode }));

import { dismissBrandingBanner, saveBranding } from "@/app/branding-actions";
import { ORGANIZATION_CHANGED_ERROR, ORGANIZATION_FIELD } from "@/lib/organization-binding";
import { FREE, PREMIUM } from "@/lib/plan";

const workspace = { id: "workspace-a", kind: "organization", clerk_org_id: "org-a" };
const caller = { userId: "user-a", orgId: "org-a", orgRole: "org:admin" };

function brandForm(scheme = "lake", color = "", organization: string | null | File = "org-a") {
  const form = new FormData();
  form.set("scheme", scheme);
  form.set("color", color);
  if (organization !== null) form.set(ORGANIZATION_FIELD, organization);
  return form;
}

function dismissForm(organization: string | null | File = "org-a") {
  const form = new FormData();
  if (organization !== null) form.set(ORGANIZATION_FIELD, organization);
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.demoCode = "DEMO01";
  mocks.origin.mockResolvedValue(undefined);
  mocks.limit.mockResolvedValue(null);
  mocks.current.mockResolvedValue({ workspace, caller, entitlements: PREMIUM });
  mocks.rpc.mockResolvedValue({ data: { restamped: 2 }, error: null });
});

describe("branding server actions", () => {
  it("saves branding for the verified matching organization with entitlement and demo code", async () => {
    expect(await saveBranding({}, brandForm("lake"))).toEqual({ applied: true, updated: 2 });
    expect(mocks.rpc).toHaveBeenCalledWith("save_workspace_brand", {
      p_workspace_id: "workspace-a",
      p_scheme: "lake",
      p_color: null,
      p_branding: true,
      p_demo_code: "DEMO01",
    });
    expect(mocks.revalidate).toHaveBeenCalledWith("/rooms/branding");
    expect(mocks.revalidate).toHaveBeenCalledWith("/rooms");
    expect(mocks.revalidate).toHaveBeenCalledWith("/rooms/[code]", "page");

    mocks.current.mockResolvedValue({ workspace, caller, entitlements: FREE });
    mocks.rpc.mockResolvedValue({ data: { restamped: 1 }, error: null });
    expect(await saveBranding({}, brandForm("custom", "#abc"))).toEqual({ applied: false, updated: 1 });
    expect(mocks.rpc).toHaveBeenLastCalledWith("save_workspace_brand", {
      p_workspace_id: "workspace-a",
      p_scheme: "custom",
      p_color: "#AABBCC",
      p_branding: false,
      p_demo_code: "DEMO01",
    });
  });

  it("dismisses the banner for a Free matching organization and skips the RPC on Premium", async () => {
    mocks.current.mockResolvedValue({ workspace, caller, entitlements: FREE });
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    expect(await dismissBrandingBanner({}, dismissForm())).toEqual({});
    expect(mocks.limit).toHaveBeenCalledWith("workspace-a", "user-a", "room", 30);
    expect(mocks.rpc).toHaveBeenCalledWith("dismiss_brand_banner", { p_workspace_id: "workspace-a" });
    expect(mocks.revalidate).toHaveBeenCalledWith("/rooms");

    vi.clearAllMocks();
    mocks.origin.mockResolvedValue(undefined);
    mocks.limit.mockResolvedValue(null);
    mocks.current.mockResolvedValue({ workspace, caller, entitlements: PREMIUM });
    expect(await dismissBrandingBanner({}, dismissForm())).toEqual({});
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.revalidate).toHaveBeenCalledWith("/rooms");
  });

  it("refuses mismatched, missing, empty, file or duplicate organization on Save without writing", async () => {
    const duplicate = brandForm("lake", "", "org-a");
    duplicate.append(ORGANIZATION_FIELD, "org-b");
    const badForms: FormData[] = [
      brandForm("lake", "", "org-b"),
      brandForm("lake", "", null),
      brandForm("lake", "", ""),
      brandForm("lake", "", new File(["org-a"], "org.txt")),
      duplicate,
      undefined as unknown as FormData,
    ];
    for (const form of badForms) {
      expect(await saveBranding({}, form)).toEqual({ error: ORGANIZATION_CHANGED_ERROR });
    }
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("refuses mismatched, missing, empty, file or duplicate organization on Not now for Free and Premium", async () => {
    const duplicate = dismissForm("org-a");
    duplicate.append(ORGANIZATION_FIELD, "org-a");
    const badForms: FormData[] = [
      dismissForm("org-b"),
      dismissForm(null),
      dismissForm(""),
      dismissForm(new File(["org-a"], "org.txt")),
      duplicate,
      undefined as unknown as FormData,
    ];
    for (const entitlements of [FREE, PREMIUM]) {
      mocks.current.mockResolvedValue({ workspace, caller, entitlements });
      for (const form of badForms) {
        expect(await dismissBrandingBanner({}, form)).toEqual({ error: ORGANIZATION_CHANGED_ERROR });
      }
    }
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("checks Origin and sign-in first, then returns organization-changed for a stale tab before room:manage", async () => {
    mocks.origin.mockRejectedValueOnce(new Error("cross origin"));
    await expect(saveBranding({}, brandForm("lake", "", "org-b"))).rejects.toThrow("cross origin");
    expect(mocks.current).not.toHaveBeenCalled();

    mocks.current.mockResolvedValue(null);
    await expect(saveBranding({}, brandForm("lake", "", "org-b"))).rejects.toThrow("redirect:/sign-in");
    await expect(dismissBrandingBanner({}, dismissForm("org-b"))).rejects.toThrow("redirect:/sign-in");

    mocks.current.mockResolvedValue({
      workspace: { id: "workspace-b", kind: "organization", clerk_org_id: "org-b" },
      caller: { userId: "user-a", orgId: "org-b", orgRole: "org:moderator" },
      entitlements: FREE,
    });
    expect(await saveBranding({}, brandForm("lake", "", "org-a"))).toEqual({ error: ORGANIZATION_CHANGED_ERROR });
    expect(await saveBranding({}, brandForm("lake", "", null))).toEqual({ error: ORGANIZATION_CHANGED_ERROR });
    expect(await dismissBrandingBanner({}, dismissForm("org-a"))).toEqual({ error: ORGANIZATION_CHANGED_ERROR });
    expect(await dismissBrandingBanner({}, dismissForm(null))).toEqual({ error: ORGANIZATION_CHANGED_ERROR });

    for (const identity of [{ ...caller, orgRole: "org:moderator" }, { ...caller, orgId: "org-b" }]) {
      mocks.current.mockResolvedValue({ workspace, caller: identity, entitlements: FREE });
      await expect(saveBranding({}, brandForm("lake", "", "org-a"))).rejects.toThrow("not-found");
      await expect(dismissBrandingBanner({}, dismissForm("org-a"))).rejects.toThrow("not-found");
    }
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it("preserves colour validation and rate limits when the organization matches", async () => {
    expect(await saveBranding({}, brandForm("custom", "not-hex"))).toHaveProperty("error");
    expect(mocks.limit).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();

    mocks.limit.mockResolvedValue({ error: "Wait", retryAfter: 12 });
    expect(await saveBranding({}, brandForm("lake"))).toEqual({ error: "Wait", retryAfter: 12 });
    mocks.current.mockResolvedValue({ workspace, caller, entitlements: FREE });
    expect(await dismissBrandingBanner({}, dismissForm())).toEqual({ error: "Wait", retryAfter: 12 });
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
});
