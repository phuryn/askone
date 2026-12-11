"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { NotAllowed, requireWorkspaceAccess } from "@/lib/authz";
import { brandChoice } from "@/lib/branding";
import { db } from "@/lib/db";
import { demoRoomCode } from "@/lib/demo-config";
import { OrganizationChanged, requireBoundOrganization } from "@/lib/organization-binding";
import { rateLimit } from "@/lib/rate-limit";
import { assertSameOrigin } from "@/lib/request";
import { currentWorkspace } from "@/lib/rooms";

export type BrandSaveState = { error?: string; updated?: number; applied?: boolean };
export type BrandDismissState = { error?: string };

async function brandManager(form: FormData) {
  await assertSameOrigin();
  const current = await currentWorkspace();
  if (!current) redirect("/sign-in");
  try {
    requireBoundOrganization(current.workspace, form);
  } catch (error) {
    if (error instanceof OrganizationChanged) return { error: error.message };
    throw error;
  }
  try {
    requireWorkspaceAccess(current.workspace, current.caller, "room:manage");
  } catch (error) {
    if (error instanceof NotAllowed) notFound();
    throw error;
  }
  return current;
}

export async function saveBranding(_previous: BrandSaveState, form: FormData): Promise<BrandSaveState> {
  const managed = await brandManager(form);
  if ("error" in managed) return managed;
  const { workspace, caller, entitlements } = managed;
  const choice = brandChoice(form.get("scheme"), form.get("color"));
  if (!choice) return { error: "Choose a scheme and enter a valid hex colour for Your colour." };
  const limited = await rateLimit(workspace.id, caller.userId, "room", 30);
  if (limited) return limited;
  const { data, error } = await db().rpc("save_workspace_brand", {
    p_workspace_id: workspace.id, p_scheme: choice.scheme, p_color: choice.color, p_branding: entitlements.branding,
    p_demo_code: demoRoomCode(),
  });
  if (error) throw error;
  const updated = data && typeof data === "object" && !Array.isArray(data) ? data.restamped : null;
  if (typeof updated !== "number") throw new Error("invalid_brand_save_result");
  revalidatePath("/rooms/branding");
  revalidatePath("/rooms");
  revalidatePath("/rooms/[code]", "page");
  return { applied: entitlements.branding, updated };
}

export async function dismissBrandingBanner(_previous: BrandDismissState, form: FormData): Promise<BrandDismissState> {
  const managed = await brandManager(form);
  if ("error" in managed) return managed;
  const { workspace, caller, entitlements } = managed;
  if (!entitlements.branding) {
    const limited = await rateLimit(workspace.id, caller.userId, "room", 30);
    if (limited) return limited;
    const { error } = await db().rpc("dismiss_brand_banner", { p_workspace_id: workspace.id });
    if (error) throw error;
  }
  revalidatePath("/rooms");
  return {};
}
