import "server-only";
import { rateLimit } from "@/lib/rate-limit";

// Assumption: an admin makes a handful of page loads and downloads per minute.
// Listing can paginate twice, so it has a smaller budget than direct calls.
const budgets = {
  list: { admin: 10, organization: 30 },
  direct: { admin: 30, organization: 90 },
} as const;

export class InvoiceRateLimited extends Error {
  constructor(readonly retryAfter: number) {
    super(`Too many invoice requests. Try again in ${retryAfter} ${retryAfter === 1 ? "second" : "seconds"}.`);
  }
}

export async function requireInvoiceBudget(workspaceId: string, userId: string, kind: keyof typeof budgets) {
  const budget = budgets[kind];
  const actor = await rateLimit(workspaceId, userId, `invoice-${kind}`, budget.admin);
  if (actor) throw new InvoiceRateLimited(actor.retryAfter);
  const organization = await rateLimit(workspaceId, "organization", `invoice-${kind}-org`, budget.organization);
  if (organization) throw new InvoiceRateLimited(organization.retryAfter);
}
