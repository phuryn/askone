import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { HostRooms } from "@/components/screens/HostRooms";
import { hasPermission, type Caller } from "@/lib/authz";
import { MARKETPLACE_LISTINGS } from "@/lib/marketplace";

const active = vi.hoisted(() => ({ id: "org_a", name: "Workshop & Co" }));
vi.mock("@clerk/nextjs", () => ({ UserButton: () => null, useOrganization: () => ({ organization: active }) }));
vi.mock("@/components/ThemeSwitch", () => ({ ThemeSwitch: () => null }));
vi.mock("@/components/screens/WorkspaceOrganizationSwitcher", () => ({ WorkspaceOrganizationSwitcher: () => null }));
vi.mock("@/components/screens/OpenRoomForm", () => ({ NewRoom: () => createElement("h1", null, "Rooms") }));
vi.mock("@/components/screens/AutoRefresh", () => ({ AutoRefresh: () => null }));
vi.mock("@/components/screens/RoomMore", () => ({ RoomMore: () => null }));

function rooms(orgRole: string) {
  const owned = { id: "ws-a", kind: "organization", clerk_org_id: "org_a" };
  const caller: Caller = { userId: "user_1", orgId: "org_a", orgRole };
  return renderToStaticMarkup(createElement(HostRooms, { open: [], prepared: [], closed: [], closedCount: 1, nextCursor: null, cursor: null,
    promotion: createElement("aside", null, "Branding offer"),
    workspace: { organization: "org_a", label: "Acme", plan: "Free", activeRoomLimit: 1, participantCap: 100,
      role: orgRole === "org:admin" ? "admin" : "moderator", canManage: hasPermission(owned, caller, "room:manage"),
      canTokens: hasPermission(owned, caller, "token:manage"), canBilling: false, invoicesEnabled: false,
      canModerate: true, canSurvey: true, canBan: true } }));
}

describe("Rooms assistant promotion", () => {
  it("uses the admin permission and puts the section below the groups and above the closing note", () => {
    const markup = rooms("org:admin");
    const positions = ["Branding offer", ">Live<", ">Upcoming<", ">Past<", "Run your sessions from your AI assistant",
      "Open an upcoming room from its console"].map(value => markup.indexOf(value));
    expect(positions.every(index => index !== -1)).toBe(true);
    expect(positions).toEqual(positions.toSorted((a, b) => a - b));
    expect(markup).toContain("Claude works in the organization you choose when you connect it, so choose Workshop &amp; Co to see them on this page.");
    for (const url of [MARKETPLACE_LISTINGS.claudePlugin.url, MARKETPLACE_LISTINGS.chatgpt.url]) {
      expect(markup).toContain(`href="${url}" target="_blank" rel="noopener noreferrer" class="btn btn--ghost btn--tap"`);
    }
    expect(markup.match(/viewBox="0 0 24 24"[^>]+fill="currentColor" aria-hidden="true"/g)).toHaveLength(2);
    expect(markup.match(/fill-rule="evenodd"/g)).toHaveLength(2);
    expect(markup).toContain('href="/claude"');
    expect(markup).toContain('href="/chatgpt"');
  });

  it("keeps the moderator's room groups and omits the admin connection offer", () => {
    const markup = rooms("org:moderator");
    expect(markup).toContain(">Past<");
    expect(markup).not.toContain("Run your sessions from your AI assistant");
  });

  it("uses neutral text while Clerk's client still shows another organization", () => {
    active.id = "org_b";
    try {
      const markup = rooms("org:admin");
      expect(markup).toContain("so choose this organization to see them on this page.");
      expect(markup).not.toContain("Workshop &amp; Co");
    } finally { active.id = "org_a"; }
  });
});
