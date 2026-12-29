import { afterEach, expect, it, vi } from "vitest";
import Privacy from "@/app/privacy/page";
import Terms from "@/app/terms/page";
import { markup, newestDefining, text } from "./support/docs";
import { MCP_CALL_RETENTION_MONTHS } from "@/lib/mcp-call-policy";

afterEach(() => vi.unstubAllEnvs());

it.each([undefined, "", "off", "on"])("discloses the contract record and request path with notice %s", value => {
  vi.stubEnv("CLERK_DELETION_NOTICE", value);
  vi.stubEnv("CLERK_WEBHOOK_SIGNING_SECRET", "whsec_never_render_this");
  const html = markup(Privacy);
  const privacy = text(html), terms = text(markup(Terms));
  for (const page of [terms, privacy]) {
    expect(page).toMatch(/Last updated 29 December 2026/);
    expect(page).toMatch(/ask us to delete (your|the) account/i);
    expect(page).not.toMatch(/choose delete|delete[^.]{0,40}in (your )?(account|organization) settings|whsec_|\{\{/i);
    expect(/last member/i.test(page)).toBe(value === "on");
  }
  const record = text(html.match(/<li>.*?<\/li>/gs)?.find(item => /contract record/i.test(item)) ?? "");
  for (const claim of [/before.*delet.*request/i, /private/i, /email/i, /organization/i,
    /terms.*accept.*if (available|recorded)/i, /plans?[^.]*payment history[^.]*only[^.]*admin/i, /establish.*defend legal claims/i,
    /31 December.*(sixth|6th) year after.*account clos/i]) expect(record).toMatch(claim);
});

it.each(["off", "on"])("explains early erasure on request with notice %s", value => {
  vi.stubEnv("CLERK_DELETION_NOTICE", value);
  const html = markup(Privacy);
  const privacy = text(html);
  const follows = text(html.match(/<p>.*?<\/p>/gs)?.find(p => /all your follows/i.test(p)) ?? "");
  expect(follows).toMatch(/delet\w* your account[^.]*end\w* all your follows/i);
  expect(follows).toMatch(/delet\w* a room[^.]*end\w* all follows/i);
  expect(follows).not.toMatch(/[a-z]\.[A-Z]/);
  expect(privacy).toMatch(/remov\w*[^.]*account ID[^.]*bans[^.]*usage logs/i);
  const analytics = html.match(/<p data-usage-log="api-mcp">.*?<\/p>/s)?.[0];
  const retention = html.match(/<li>.*?<\/li>/gs)?.find(item => /API and MCP usage log/i.test(item));
  for (const section of [analytics, retention]) {
    const duration = text(section ?? "").split(".").find(s => s.includes(MCP_CALL_RETENTION_MONTHS + " months"));
    expect(duration, "usage log retention in " + text(section ?? "").slice(0, 60)).toMatch(/unless.*delet\w*.*(earlier|sooner).*organization/i);
  }
  expect(privacy).not.toMatch(/whether or not[^.]*workspace|usage log[^.]*keep the retention periods/i);
});

it("ties the webhook notice to remaining members, surviving data and the deletion RPC", () => {
  vi.stubEnv("CLERK_DELETION_NOTICE", "on");
  const privacy = text(markup(Privacy)), terms = text(markup(Terms));
  for (const page of [privacy, terms]) {
    expect(page).toMatch(/administrator[^.]+ask us[^.]+delete/i);
    expect(page).toMatch(/Clerk[^.]+last member[^.]+permanently delete[^.]+rooms/i);
    expect(page).toMatch(/other members[^.]+keep[^.]+rooms/i);
    expect(page).toMatch(/check again[^.]+ask Clerk[^.]+still empty/i);
  }
  expect(privacy).toMatch(/delet\w*[^.]*saved billing details[^.]*organization/i);
  expect(privacy).toMatch(/logo[^.]*browser[^.]*download\w*[^.]*remain/i);
  expect(privacy).toMatch(/invoice service keeps issued invoices/i);
  expect(privacy).toMatch(/Postmark[^.]+delivery log[^.]+45 days by default/i);
  expect(privacy).toMatch(/backups within days/i);
  expect(privacy).toMatch(/anonymous[^.]+stay with those rooms/i);
  const sql = newestDefining("function public.delete_clerk_data(");
  expect(sql).toMatch(/delete from public\.mcp_calls where workspace_id = v_workspace or clerk_org_id = p_clerk_org_id/);
  expect(sql).toMatch(/update public\.mcp_calls set clerk_user_id = null where clerk_user_id = p_clerk_user_id/);
  expect(sql).toContain("perform public.stop_account_follows(p_clerk_user_id => p_clerk_user_id)");
  expect(sql).toContain("update public.participant_bans set banned_by = 'deleted'");
  expect(sql).toContain("delete from public.workspaces where id = v_workspace");
});
