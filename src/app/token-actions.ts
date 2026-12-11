"use server";
import { z } from "zod";
import { ApiError } from "@/lib/api-contract";
import { requireWorkspaceAccess } from "@/lib/authz";
import { listApiTokens, mintApiToken, revokeApiToken, type TokenSummary } from "@/lib/api-tokens";
import { currentWorkspace } from "@/lib/rooms";
import { assertSameOrigin } from "@/lib/request";
import {
  ORGANIZATION_CHANGED_ERROR,
  ORGANIZATION_CHANGED_LOAD_ERROR,
  OrganizationChanged,
  requireBoundOrganization,
} from "@/lib/organization-binding";
import { rateLimit } from "@/lib/rate-limit";

export type TokenState = {
  error?: string;
  code?: "organization_changed";
  retryAfter?: number;
  plaintext?: string;
  success?: string;
  tokens?: TokenSummary[];
  organization?: string;
};
async function tokenContext(input: unknown, mutation = true) {
  if (mutation) await assertSameOrigin();
  const current = await currentWorkspace();
  if (!current) throw new ApiError(401, "signed_out", "Sign in to manage API tokens.");
  const organization = requireBoundOrganization(
    current.workspace,
    input,
    mutation ? ORGANIZATION_CHANGED_ERROR : ORGANIZATION_CHANGED_LOAD_ERROR,
  );
  requireWorkspaceAccess(current.workspace, current.caller, "token:manage");
  if (mutation) {
    const limited = await rateLimit(current.workspace.id, current.caller.userId, "tokens", 10);
    if (limited) throw new ApiError(429, "rate_limited", limited.error, limited.retryAfter);
  }
  return { ...current, organization };
}
function failure(error: unknown): TokenState {
  if (error instanceof OrganizationChanged) return { code: "organization_changed", error: error.message };
  if (error instanceof ApiError) return { error: error.message, retryAfter: error.retryAfter };
  if (error instanceof z.ZodError) return { error: "Enter a name of 1–80 characters without control characters." };
  return { error: "Could not complete the token change. Reopen the organization profile to check its status." };
}
export async function loadApiTokens(input?: unknown): Promise<TokenState> {
  try {
    const { workspace, caller, organization } = await tokenContext(input, false);
    return { tokens: await listApiTokens(workspace, caller), organization };
  } catch (error) { return failure(error); }
}
export async function createToken(form: FormData): Promise<TokenState> {
  try {
    const { workspace, caller } = await tokenContext(form);
    const plaintext = await mintApiToken(workspace, caller, { id: form.get("id"), name: form.get("name"), scopes: form.getAll("scopes") });
    return { plaintext };
  } catch (error) { return failure(error); }
}
export async function revokeToken(form: FormData): Promise<TokenState> {
  try {
    const { workspace, caller } = await tokenContext(form);
    await revokeApiToken(workspace, caller, z.uuid().parse(form.get("id")));
    return { success: "Token revoked." };
  } catch (error) { return failure(error); }
}
