import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs", async () => {
  const { createElement } = await import("react");
  function ProfilePage({ label, url, children }: { label: string; url: string; children: ReactNode }) {
    return createElement("section", { "data-label": label, "data-url": url }, children);
  }
  const OrganizationSwitcher = Object.assign(
    ({ children }: { children?: ReactNode }) => createElement("div", { "data-switcher": true }, children),
    { OrganizationProfilePage: ProfilePage, OrganizationProfileLink: ({ label, url }: { label: string; url: string }) =>
      createElement("a", { href: url }, label) },
  );
  return { OrganizationSwitcher, useOrganization: () => ({ organization: { id: "org_fixture" } }) };
});
vi.mock("@/components/screens/ApiTokens", () => ({
  ApiTokens: ({ organization }: { organization?: string }) => createElement("p", { "data-token-org": organization ?? "" }, "Token page"),
}));
vi.mock("@/components/screens/Invoices", () => ({ OrganizationInvoices: () => createElement("p", null, "Invoice page") }));

import { WorkspaceOrganizationSwitcher } from "@/components/screens/WorkspaceOrganizationSwitcher";

describe("Clerk organization-profile custom pages", () => {
  it.each([
    [false, false], [true, false], [false, true], [true, true],
  ])("gates Branding=%s and tokens=%s on their exact permissions", (canManage, canTokens) => {
    const markup = renderToStaticMarkup(createElement(WorkspaceOrganizationSwitcher, { organization: "org_fixture", canManage, canTokens, canBilling: false, invoicesEnabled: true }));
    expect(markup.includes('<a href="/rooms/branding">Branding</a>')).toBe(canManage);
    expect(markup.includes('data-url="api-tokens"')).toBe(canTokens);
    expect(markup.includes('data-label="API tokens"')).toBe(canTokens);
    if (canTokens) expect(markup).toContain('data-token-org="org_fixture"');
  });
  it("fails API tokens binding closed when Clerk's client organization disagrees with the page", () => {
    const markup = renderToStaticMarkup(createElement(WorkspaceOrganizationSwitcher, { organization: "org_other", canManage: false, canTokens: true, canBilling: false, invoicesEnabled: true }));
    expect(markup).toContain('data-token-org=""');
    expect(markup).not.toContain('data-token-org="org_fixture"');
    expect(markup).not.toContain('data-token-org="org_other"');
  });
  it.each([false, true])("gates invoices on billing:manage=%s independently of the other permissions", canBilling => {
    const markup = renderToStaticMarkup(createElement(WorkspaceOrganizationSwitcher, { organization: "org_fixture", canManage: false, canTokens: false, canBilling, invoicesEnabled: true }));
    expect(markup.includes('data-url="askone-invoices"')).toBe(canBilling);
    if (canBilling) expect(markup.indexOf('data-label="billing"')).toBeLessThan(markup.indexOf('data-label="Invoices"'));
    // Unlisted native defaults must keep their leading root position. Listing
    // General/Members too can promote an additional vendor default to root.
    expect(markup).not.toContain('data-label="general"');
    expect(markup).not.toContain('data-label="members"');
  });
  it("omits the Invoices page with off for an admin while registering Clerk Billing", () => {
    const props = { organization: "org_fixture", canManage: true, canTokens: true, canBilling: true, invoicesEnabled: false };
    const markup = renderToStaticMarkup(createElement(WorkspaceOrganizationSwitcher, props));
    expect(markup).not.toContain("askone-invoices");
    expect(markup).not.toContain("Invoice page");
    expect(markup).toContain('data-label="billing"');
    expect(markup).toContain('data-url="api-tokens"');
    expect(markup).toContain('<a href="/rooms/branding">Branding</a>');
  });
});
