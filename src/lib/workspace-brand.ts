import "server-only";
import { cache } from "react";
import { requireWorkspaceAccess, type Caller, type WorkspaceRef } from "./authz";
import { storedBrandScale } from "./brand-scale";
import { db } from "./db";
import { demoRoomCode } from "./demo-config";
import type { Entitlements } from "./plan";

// Request-local. The page and viewport can share the saved choice after each
// has authorized the same workspace. The database fetch itself is no-store.
const readWorkspaceBrand = cache(async (workspaceId: string) => {
  const { data, error } = await db().from("workspace_brand").select("scheme,color,saved_at,banner_dismissed_at")
    .eq("workspace_id", workspaceId).maybeSingle();
  if (error) throw error;
  return data;
});

export async function workspaceBrand(workspace: WorkspaceRef, caller: Caller) {
  requireWorkspaceAccess(workspace, caller, "room:manage");
  return readWorkspaceBrand(workspace.id);
}

export const memberBrand = cache(async (workspace: WorkspaceRef, caller: Caller, entitlements: Entitlements) => {
  requireWorkspaceAccess(workspace, caller, "room:read");
  if (!entitlements.branding) return null;
  const saved = await readWorkspaceBrand(workspace.id);
  return storedBrandScale(saved?.scheme, saved?.color);
});

export async function brandedRoomCounts(workspace: WorkspaceRef, caller: Caller) {
  requireWorkspaceAccess(workspace, caller, "room:manage");
  const demo = demoRoomCode();
  const roomCount = (stamped: boolean) => {
    const query = db().from("rooms").select("id", { count: "exact", head: true })
      .eq("workspace_id", workspace.id).eq("branding_enabled", stamped);
    return demo ? query.neq("code", demo) : query;
  };
  const [active, closed, unstamped] = await Promise.all([
    roomCount(true).in("status", ["open", "prepared"]), roomCount(true).eq("status", "closed"),
    roomCount(false),
  ]);
  const failed = active.error ?? closed.error ?? unstamped.error;
  if (failed) throw failed;
  // The downgrade note counts open and upcoming rooms. Premium Save covers every state.
  return { active: active.count ?? 0, unstamped: unstamped.count ?? 0, hadBrandedRooms: Boolean(active.count || closed.count) };
}

/** The member bar's lamp on Branding: lit while any of the workspace's rooms
 *  is open, the rows Rooms lights it for (`listRooms`). Until `2026-12-08` the
 *  page passed `live={false}`, so the lamp went grey on the way from Rooms to
 *  Branding while a room was still open. */
export async function hasOpenRoom(workspace: WorkspaceRef, caller: Caller) {
  requireWorkspaceAccess(workspace, caller, "room:manage");
  const { count, error } = await db().from("rooms").select("id", { count: "exact", head: true })
    .eq("workspace_id", workspace.id).eq("status", "open");
  if (error) throw error;
  return (count ?? 0) > 0;
}

export async function newestOpenBrandRoom(workspace: WorkspaceRef, caller: Caller) {
  requireWorkspaceAccess(workspace, caller, "room:manage");
  const query = db().from("rooms").select("code")
    .eq("workspace_id", workspace.id).eq("status", "open")
    .order("opened_at", { ascending: false }).order("id", { ascending: false }).limit(1);
  const demo = demoRoomCode();
  const { data, error } = await (demo ? query.neq("code", demo) : query).maybeSingle();
  if (error) throw error;
  return data?.code ?? null;
}
