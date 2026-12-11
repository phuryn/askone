import type { WorkspaceRef } from "./authz";

/** Shared refusal wording across organization-bound pages when a cross-tab switch
 *  changes the session's active organization before a write dispatches. */
export const ORGANIZATION_CHANGED_ERROR =
  "Your active organization changed in another tab, so nothing was saved — switch back to the earlier organization to continue here, or reload to open the one that is active now.";

/** Refusal wording for organization-bound loads (API token list, workspace logo)
 *  when a cross-tab switch changes the active organization before a read runs. */
export const ORGANIZATION_CHANGED_LOAD_ERROR =
  "Your active organization changed in another tab, so this view could not load — switch back to the earlier organization to continue here, or reload to open the one that is active now.";

/** Notice shown under a newly created API token when the active organization
 *  changes in another tab between creation and the follow-up list refresh. */
export const ORGANIZATION_CHANGED_TOKEN_REFRESH_ERROR =
  "Your token was created and is in the earlier organization's list, but the list could not refresh because your active organization changed in another tab — switch back to continue here.";

export const ORGANIZATION_FIELD = "organization";

export class OrganizationChanged extends Error {
  constructor(message = ORGANIZATION_CHANGED_ERROR) {
    super(message);
    this.name = "OrganizationChanged";
  }
}

/** Extracts an echoed Clerk organization id from a `FormData` or plain object
 *  carrying `{ organization }`. Missing, empty, repeated or non-string values
 *  return null so the caller is refused uniformly. */
function echoedOrganization(input: unknown): string | null {
  if (input instanceof FormData) {
    const values = input.getAll(ORGANIZATION_FIELD);
    if (values.length !== 1) return null;
    const value = values[0];
    return typeof value === "string" && value.length > 0 ? value : null;
  }
  if (input !== null && typeof input === "object" && !Array.isArray(input) && Object.hasOwn(input, ORGANIZATION_FIELD)) {
    const value = (input as Record<string, unknown>)[ORGANIZATION_FIELD];
    return typeof value === "string" && value.length > 0 ? value : null;
  }
  return null;
}

/** Verifies that the active organization from the verified session still matches
 *  the organization echoed by the client (the one its page, dialog or billing
 *  editor loaded or opened for, or for invoice actions outside the editor its
 *  latest load).
 *
 *  The echoed value is an expectation only, never authority: callers resolve
 *  the verified session (`currentWorkspace()`), run this check before
 *  `requireWorkspaceAccess(...)` so a stale tab gets `OrganizationChanged`
 *  regardless of the caller's role in the newly active organization, and still
 *  require the matching permission before any rate limit, read or write. This
 *  check can only refuse; it never replaces, skips or weakens the permission
 *  check that follows. A missing, malformed, repeated or mismatched echo always
 *  throws `OrganizationChanged`. */
export function requireBoundOrganization(
  workspace: WorkspaceRef,
  input: unknown,
  message = ORGANIZATION_CHANGED_ERROR,
): string {
  const active = workspace.clerk_org_id;
  const expected = echoedOrganization(input);
  if (!active || expected !== active) throw new OrganizationChanged(message);
  return active;
}
