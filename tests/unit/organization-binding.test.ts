import { describe, expect, it } from "vitest";
import {
  ORGANIZATION_CHANGED_ERROR,
  ORGANIZATION_CHANGED_LOAD_ERROR,
  ORGANIZATION_CHANGED_TOKEN_REFRESH_ERROR,
  ORGANIZATION_FIELD,
  OrganizationChanged,
  requireBoundOrganization,
} from "@/lib/organization-binding";

const workspace = { id: "workspace-a", kind: "organization", clerk_org_id: "org_a" };

function formWith(...values: (string | File)[]) {
  const form = new FormData();
  for (const value of values) form.append(ORGANIZATION_FIELD, value);
  return form;
}

describe("organization binding helper", () => {
  it("accepts a matching echoed organization from an object or FormData", () => {
    expect(requireBoundOrganization(workspace, { organization: "org_a", extra: 1 })).toBe("org_a");
    expect(requireBoundOrganization(workspace, formWith("org_a"))).toBe("org_a");
  });

  it("uses one plain sentence per meaning: write refusal, load refusal, and post-create token refresh", () => {
    const error = new OrganizationChanged();
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe(ORGANIZATION_CHANGED_ERROR);
    for (const sentence of [
      ORGANIZATION_CHANGED_ERROR,
      ORGANIZATION_CHANGED_LOAD_ERROR,
      ORGANIZATION_CHANGED_TOKEN_REFRESH_ERROR,
    ]) {
      expect(sentence.endsWith(".")).toBe(true);
      expect(sentence.slice(0, -1)).not.toContain(".");
      expect(sentence).toMatch(/another tab/i);
      expect(sentence).not.toMatch(/reload and try again/i);
    }

    expect(ORGANIZATION_CHANGED_ERROR).toMatch(/nothing was saved/i);
    expect(ORGANIZATION_CHANGED_ERROR).toMatch(/switch back.*earlier organization.*continue here/i);
    expect(ORGANIZATION_CHANGED_ERROR).toMatch(/reload.*active now/i);

    expect(ORGANIZATION_CHANGED_LOAD_ERROR).toMatch(/could not load/i);
    expect(ORGANIZATION_CHANGED_LOAD_ERROR).not.toMatch(/nothing was saved/i);
    expect(ORGANIZATION_CHANGED_LOAD_ERROR).toMatch(/switch back.*earlier organization.*continue here/i);
    expect(ORGANIZATION_CHANGED_LOAD_ERROR).toMatch(/reload.*active now/i);

    expect(ORGANIZATION_CHANGED_TOKEN_REFRESH_ERROR).toMatch(/token was created/i);
    expect(ORGANIZATION_CHANGED_TOKEN_REFRESH_ERROR).toMatch(/earlier organization's list/i);
    expect(ORGANIZATION_CHANGED_TOKEN_REFRESH_ERROR).toMatch(/list could not refresh/i);
    expect(ORGANIZATION_CHANGED_TOKEN_REFRESH_ERROR).toMatch(/switch back.*continue here/i);
    expect(ORGANIZATION_CHANGED_TOKEN_REFRESH_ERROR).not.toMatch(/nothing was saved/i);

    const loadError = new OrganizationChanged(ORGANIZATION_CHANGED_LOAD_ERROR);
    expect(loadError).toBeInstanceOf(OrganizationChanged);
    expect(loadError.message).toBe(ORGANIZATION_CHANGED_LOAD_ERROR);
    expect(() => requireBoundOrganization(workspace, { organization: "org_b" }, ORGANIZATION_CHANGED_LOAD_ERROR))
      .toThrow(ORGANIZATION_CHANGED_LOAD_ERROR);
  });

  it("refuses mismatched, missing, empty, malformed, inherited and duplicate values", () => {
    const inherited = Object.create({ organization: "org_a" }) as object;
    const arrayWithField = Object.assign([], { organization: "org_a" });
    const badInputs: unknown[] = [
      { organization: "org_b" },
      {},
      { organization: "" },
      { organization: null },
      { organization: undefined },
      { organization: 42 },
      { organization: ["org_a"] },
      "org_a",
      "",
      null,
      undefined,
      42,
      arrayWithField,
      inherited,
      new FormData(),
      formWith("org_b"),
      formWith(""),
      formWith(new File(["org_a"], "org.txt")),
      formWith("org_a", "org_b"),
      formWith("org_a", "org_a"),
    ];
    for (const input of badInputs) {
      expect(() => requireBoundOrganization(workspace, input)).toThrow(OrganizationChanged);
    }
  });

  it("refuses when the workspace has no Clerk organization id", () => {
    for (const clerk_org_id of [null, ""]) {
      const anonymous = { id: "workspace-z", kind: "zoom", clerk_org_id };
      expect(() => requireBoundOrganization(anonymous, { organization: "" })).toThrow(OrganizationChanged);
      expect(() => requireBoundOrganization(anonymous, formWith("org_a"))).toThrow(OrganizationChanged);
    }
  });
});
