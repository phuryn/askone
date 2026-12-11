"use client";

import { OrganizationSwitcher, useOrganization } from "@clerk/nextjs";
import { Image, KeyRound, ReceiptText } from "lucide-react";
import { ApiTokens } from "./ApiTokens";
import { OrganizationInvoices } from "./Invoices";

/** Clerk owns the organization-profile modal and its navigation. These custom
 * pages are direct switcher children because Clerk uses that relationship to
 * register their portals in the modal opened by Manage organization. */
export function WorkspaceOrganizationSwitcher({ organization: pageOrganization, canManage, canTokens, canBilling, invoicesEnabled }: {
  organization: string;
  canManage: boolean;
  canTokens: boolean;
  canBilling: boolean;
  invoicesEnabled: boolean;
}) {
  const { organization } = useOrganization();
  // Bind API tokens to the organization this page loaded for, and fail closed
  // if Clerk's client organization already disagrees (for example after an
  // AutoRefresh or cross-tab focus sync).
  const tokenOrganization = !organization || organization.id === pageOrganization ? pageOrganization : undefined;
  // `hidePersonal`, because § 2.6 makes every member workspace an organization: a
  // session without one is *pending*, which `auth()` treats as signed out, so a
  // personal entry in this switcher is an offer to leave the product. Measured
  // `2026-09-20`: the popover renders no such entry either way, because the
  // instance has `force_organization_selection` on and Clerk suppresses it
  // itself. That is a vendor behaviour reacting to a dashboard setting, and it
  // was `hidePersonal={false}` — the app asking for the entry and the vendor
  // declining. Say what the product means instead of depending on that.
  return <OrganizationSwitcher hidePersonal afterSelectOrganizationUrl="/rooms" afterCreateOrganizationUrl="/rooms">
    {/* Reorder only Billing. Clerk places unmentioned defaults first; keeping
        its leading defaults preserves the profile's native root route. */}
    <OrganizationSwitcher.OrganizationProfilePage label="billing" />
    {canBilling && invoicesEnabled && <OrganizationSwitcher.OrganizationProfilePage key="organization-invoices" label="Invoices" url="askone-invoices" labelIcon={<ReceiptText size={16} aria-hidden="true" />}>
      <OrganizationInvoices key={organization?.id} />
    </OrganizationSwitcher.OrganizationProfilePage>}
    {canManage && <OrganizationSwitcher.OrganizationProfileLink
      label="Branding" url="/rooms/branding" labelIcon={<Image size={16} aria-hidden="true" />} />}
    {canTokens && <OrganizationSwitcher.OrganizationProfilePage
      label="API tokens" url="api-tokens" labelIcon={<KeyRound size={16} aria-hidden="true" />}>
      <ApiTokens organization={tokenOrganization} />
    </OrganizationSwitcher.OrganizationProfilePage>}
  </OrganizationSwitcher>;
}
