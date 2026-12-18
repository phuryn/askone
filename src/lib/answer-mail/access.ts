import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import { hasPermission, requireWorkspaceAccess, type Caller, type WorkspaceRef } from "../authz";

// A session can outlive a demotion. Require both the verified active
// organization and current membership, including on an already-open console.
export async function maySendAnswers(workspace: WorkspaceRef, caller: Caller | null) {
  if (!caller?.orgId || !hasPermission(workspace, caller, "room:manage")) return false;
  try {
    const client = await clerkClient();
    const { data } = await client.organizations.getOrganizationMembershipList({
      organizationId: caller.orgId, userId: [caller.userId], limit: 1,
    });
    const member = data.find(row => row.organization.id === caller.orgId && row.publicUserData?.userId === caller.userId);
    requireWorkspaceAccess(workspace, { ...caller, orgRole: member?.role ?? null }, "room:manage");
    return true;
  } catch {
    // Fail closed without taking down ordinary moderation during a Clerk outage.
    return false;
  }
}
