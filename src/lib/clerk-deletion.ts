import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import { db } from "./db";
import { demoRoomCode } from "./demo-config";

function gone(error: unknown) {
  return typeof error === "object" && error !== null && "status" in error && error.status === 404;
}

// No role filter. An organization with moderators alone still has members.
async function empty(organizationId: string) {
  const { organizations } = await clerkClient();
  const { data, totalCount } = await organizations.getOrganizationMembershipList({ organizationId, limit: 1 });
  if (!Array.isArray(data) || !Number.isSafeInteger(totalCount) || totalCount < 0 ||
      (totalCount === 0) !== (data.length === 0)) throw new Error("membership_check_failed");
  return totalCount === 0;
}

type Subject = { p_clerk_user_id: string } | { p_clerk_org_id: string };

export async function erase(subject: Subject) {
  const { data, error } = await db().rpc("delete_clerk_data", { ...subject, p_demo_code: demoRoomCode() });
  if (error) throw error;
  if (data === "demo_protected") {
    console.error(JSON.stringify({ event: "clerk_deletion_demo_protected",
      organizationId: "p_clerk_org_id" in subject ? subject.p_clerk_org_id : undefined }));
    return false;
  }
  if (data !== "ok") throw new Error("unexpected_deletion_result");
  return true;
}

export async function removeEmptyOrganization(organizationId: string) {
  try {
    if (!await empty(organizationId)) return;
  } catch (error) {
    // organization.deleted handles the workspace independently of delivery order.
    if (gone(error)) return;
    throw error;
  }
  if (!await erase({ p_clerk_org_id: organizationId })) return;
  // SQL can wait on room locks. Recheck before the irreversible provider call.
  // Clerk offers no conditional DELETE. Its failure cannot undo the DB commit.
  try {
    if (!await empty(organizationId)) {
      console.error(JSON.stringify({ event: "clerk_organization_rejoined", organizationId }));
      return;
    }
    await (await clerkClient()).organizations.deleteOrganization(organizationId);
  } catch (error) {
    if (!gone(error)) console.error(JSON.stringify({ event: "clerk_organization_cleanup_failed", organizationId }));
  }
}
