import { expect, it } from "vitest";
import Privacy from "@/app/privacy/page";
import Terms from "@/app/terms/page";
import Guide from "@/app/docs/answers-by-email/page";
import { markup, newestDefining, source, text } from "./support/docs";

const policy = text(markup(Privacy));
const terms = text(markup(Terms));
const guide = text(markup(Guide));
const follow = source("supabase/migrations/20261217110000_answer_follows.sql");
const stop = source("supabase/migrations/20261217170000_stop_answer_mail.sql");
const delivery = source("supabase/migrations/20261217160000_closing_notice.sql");
const selection = newestDefining(/create (or replace )?function public\.outstanding_answer_questions\(/i);
const waiting = newestDefining(/create or replace view public\.email_waiting_questions/i);
const mail = (file: string) => source("src/lib/answer-mail/" + file + ".ts");

it("pins voluntary browser-specific following to the verified confirmation and private projections", () => {
  expect(source("src/app/about/page.tsx")).toContain("Following questions by email is optional and requires a free account");
  expect(terms).toContain("you need a free account");
  expect(policy).toContain("every question you ask from this browser in this room, before or after you follow");
  expect(policy).toContain("Your host, moderators and their organization never receive your account details or email");
  expect(policy).toContain("With your consent (Art. 6(1)(a) GDPR)");
  expect(source("src/app/follow/actions.ts")).toMatch(/verifiedEmail\(caller.userId\)[\s\S]*if \(!email\)[\s\S]*spendFollow\(proof.hash, code, caller.userId\)/);
  expect(follow).toContain("insert into public.answer_follows(participant_id,room_id,clerk_user_id,group_id)");
  expect(source("src/lib/rooms.ts")).toContain('from("email_waiting_questions").select("question_id")');
  expect(mail("send")).toContain("counts.nullable().parse(await prepare(workspaceId, roomId, false))");
  expect(policy).toContain("askone_follow");
  expect(source("src/lib/follow.ts")).toContain('path: "/follow", to: "/follow", maxAge: 600');
});

it("requires a written answer for either public status and keeps a mark alone waiting", () => {
  expect.soft(selection).toMatch(/\(q\.status in \('approved','answered'\) or \(q\.status='pending' and q\.unpublished_email_reply\)\)\s+and q\.answer_body ~/);
  expect.soft(waiting).toContain("q.status in ('pending','approved','answered')");
  expect(waiting).toContain("q.answer_body is null or q.answer_body !~");
});

it("ties the Send decision, own list, duplicate risk and absence of recall to selection and completion", () => {
  expect(policy).toContain("only when a room administrator confirms Send answers by email");
  expect(terms).toContain("another send can repeat it");
  expect(terms).toContain("cannot recall an email");
  expect(terms).toContain("cannot promise an answer, delivery or a delivery time");
  expect(guide).toContain("If AskOne loses confirmation");
  expect(mail("access")).toContain('!hasPermission(workspace, caller, "room:manage")');
  expect(source("src/app/rooms/[code]/answer-send/route.ts")).toContain("send ? await sendReadyAnswers");
  expect(stop).toContain("public.ready_answer_questions(p_workspace_id,p_room_id,v_now)");
  expect(stop).toContain("group by l.send_id,q.clerk_user_id,q.group_id");
  expect(selection).toContain("f.participant_id=q.participant_id and f.room_id=q.room_id");
  expect(selection).toContain("s.result in ('accepted','inactive')");
  expect(selection).toContain("s.started_at>public.answer_lease_cutoff(p_now)");
  expect(policy).toContain("the host's latest written reply to each one");
  expect(policy + guide).not.toMatch(/a note that the host marked|no written answer was added/i);
  expect(terms).toContain("each question's written answer once");
  expect(mail("send")).toContain("answer: q.comment,");
  expect(mail("send")).not.toContain("ANSWER_MARK_ONLY");
  expect(mail("digest")).toContain('link("Stop all answer emails", stopUrl)');
  expect(mail("postmark-request")).toContain('redirect: "error"');
});

it("ties both Stops and retention to the delete targets, group lookup and room cascade", () => {
  for (const page of [policy, terms]) {
    expect(page).toContain("Stop following in this room");
    expect(page).toContain("Stop all answer emails");
    expect(page).toContain("unsubscribe action");
    expect(page).toContain("account, questions and votes");
  }
  expect(policy).toContain("a hash of the Stop code");
  expect(policy).toContain("We keep a room while its schedule repeats and for at least 30 days after the repeat ends.");
  expect(policy).toContain("A later one-off session delays deletion until at least 30 days after its scheduled start.");
  expect(policy).toContain("Changing or removing the schedule never brings deletion forward while the room stays closed.");
  expect(policy).toContain("Reopening cancels deletion. The 30 days start over when the room closes again.");
  expect(policy).toContain("To request deletion of your account or questions");
  expect(policy).toContain("Until room deletion we keep send records");
  expect(policy).toContain("verified primary address is missing");
  expect(delivery).toContain("delete from public.answer_follows where room_id=p_room_id and clerk_user_id=p_missing_account");
  expect(source("supabase/migrations/20261217130000_answer_sends.sql")).toContain("references public.questions(id) on delete cascade");
  expect(follow).toContain("delete from public.answer_follows where participant_id=v_participant");
  const accountStop = newestDefining("function public.stop_account_follows(");
  expect(newestDefining("function public.stop_answer_mail(")).toContain("public.stop_account_follows(p_stop_hash => p_stop_hash)");
  expect(accountStop).toContain("delete from public.answer_follows f where f.clerk_user_id = v_user");
  expect(accountStop).toContain("f.group_id = v_group and f.stop_hash = p_stop_hash");
  expect(accountStop).not.toMatch(/delete from public\.(questions|votes|participants|answer_sends)\b/);
  expect(source("src/app/api/answer-stop/[token]/route.ts")).toContain('rpc("stop_answer_mail", { p_stop_hash: hash })');
  expect(source("supabase/migrations/20261217130000_answer_sends.sql")).toContain("references public.rooms(id) on delete cascade");
  expect(source("supabase/migrations/20261211120000_organization_room_purge.sql")).toContain("delete from public.rooms");
  // organization-retention.test.ts checks the latest close, reopen and scheduled purge functions.
});

it("names the actual processor and safeguards, suppressed addresses and the one closer notice", () => {
  expect(policy).toContain("Postmark (AC PM LLC)");
  expect(policy).toContain("United States");
  expect(policy).toContain("Data Privacy Framework");
  expect(policy).toContain("Standard Contractual Clauses");
  expect(markup(Privacy)).toContain('href="https://postmarkapp.com/dpa"');
  expect(policy).toContain("hard bounce or reported spam complaint");
  expect(policy).toContain("default of 45 days");
  expect(markup(Privacy)).toContain("postmarkapp.com/support/article/how-long-are-inbound-and-outbound-messages-stored-in-activity");
  expect(policy).toContain("we try once to send you a reminder");
  expect(mail("postmark-request")).toContain('request("https://api.postmarkapp.com/email"');
  expect(mail("postmark-request")).toContain("To: to, ...content");
  expect(mail("postmark-request")).toContain("Metadata: { send_id: sendId }");
  expect(mail("postmark-request")).toContain('response.status === 422 && ErrorCode === 406) return { result: "inactive" }');
  expect(mail("postmark")).toContain("await verifiedEmail(accountId)");
  expect(source("src/lib/organization-service.ts")).toContain('primary?.verification?.status === "verified"');
  expect(delivery).toContain("create unique index answer_reminder_per_close");
  expect(mail("closing-notice")).toContain("transport.deliver(close.closer, id, closingNotice(close, people, ready, requestOrigin())");
  expect(mail("content")).toContain('origin + "/docs/answers-by-email"');
});
