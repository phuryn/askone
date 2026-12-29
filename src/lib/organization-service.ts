import "server-only";
import { clerkClient } from "@clerk/nextjs/server";

// A signed credential can outlive the account, membership or organization.
// Check the exact pair, even though the query itself is already filtered.
export async function currentMembershipRole(organizationId: string, userId: string) {
  try {
    const { data } = await (await clerkClient()).organizations.getOrganizationMembershipList({
      organizationId, userId: [userId], limit: 1,
    });
    return data.find(row => row.organization.id === organizationId && row.publicUserData?.userId === userId)?.role ?? null;
  } catch (error) {
    if (error && typeof error === "object" && "status" in error && error.status === 404) return null;
    throw new Error("membership_check_failed");
  }
}

export async function verifiedEmail(userId: string): Promise<string | null> {
  const user = await (await clerkClient()).users.getUser(userId);
  const primary = user.emailAddresses.find(email => email.id === user.primaryEmailAddressId);
  return primary?.verification?.status === "verified" ? primary.emailAddress : null;
}
