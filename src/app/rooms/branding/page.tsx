import { UserButton } from "@clerk/nextjs";
import { notFound, redirect } from "next/navigation";
import { Bar, Cluster, Page, PageBack, PageHead, Screen } from "@/components/kit";
import { RoomBrandStyle } from "@/components/RoomBrandStyle";
import { Branding } from "@/components/screens/Branding";
import { WorkspaceOrganizationSwitcher } from "@/components/screens/WorkspaceOrganizationSwitcher";
import { brandChoice, DEFAULT_BRAND } from "@/lib/branding";
import { dayLabel } from "@/lib/format";
import { roomBrandViewport } from "@/lib/room-brand-viewport";
import { currentWorkspace } from "@/lib/rooms";
import { brandedRoomCounts, hasOpenRoom, memberBrand, newestOpenBrandRoom, workspaceBrand } from "@/lib/workspace-brand";
import { workspaceLogo } from "@/lib/workspace-logo";

export const dynamic = "force-dynamic";
export const metadata = { title: "Branding", robots: { index: false, follow: false } };

export async function generateViewport() {
  const current = await currentWorkspace();
  return roomBrandViewport(current?.view.canManage
    ? await memberBrand(current.workspace, current.caller, current.entitlements) : null);
}

export default async function BrandingPage() {
  const current = await currentWorkspace();
  if (!current) redirect("/sign-in");
  if (!current.view.canManage) notFound();
  const { workspace, caller, view, entitlements } = current;
  const [stored, logo, rooms, newestOpenRoomCode, brand, live] = await Promise.all([
    workspaceBrand(workspace, caller),
    workspaceLogo(workspace, caller),
    brandedRoomCounts(workspace, caller),
    entitlements.branding ? newestOpenBrandRoom(workspace, caller) : null,
    memberBrand(workspace, caller, entitlements),
    hasOpenRoom(workspace, caller),
  ]);
  return <>
    <RoomBrandStyle brand={brand} />
    <Screen>
      <Bar live={live} plan={view.plan} account={<Cluster>
        <WorkspaceOrganizationSwitcher organization={view.organization} canManage={view.canManage} canTokens={view.canTokens} canBilling={view.canBilling} invoicesEnabled={view.invoicesEnabled} />
        <UserButton />
      </Cluster>} />
      <Page>
        <PageBack href="/rooms">Rooms</PageBack>
        <PageHead title="Branding" />
        <Branding key={workspace.id} organization={view.organization} branding={entitlements.branding} canBilling={view.canBilling}
          saved={brandChoice(stored?.scheme, stored?.color) ?? DEFAULT_BRAND}
          savedDate={stored?.saved_at ? { iso: stored.saved_at, label: dayLabel(stored.saved_at) } : null}
          initialLogo={logo} active={rooms.active} unstamped={rooms.unstamped} hadBrandedRooms={rooms.hadBrandedRooms}
          newestOpenRoomCode={newestOpenRoomCode} />
      </Page>
    </Screen>
  </>;
}
