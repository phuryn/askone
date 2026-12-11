import { describe, expect, it } from "vitest";
import { roomQaMarkdown } from "@/lib/api-markdown";
import type { ApiQaPage } from "@/lib/host-api";

const question = (body: string, status: "pending" | "approved" | "answered", votes: number, answer: string | null = null) => ({
  id: body, body, status, votes, answer, answered_at: null, pinned: false, created_at: "2026-09-20T10:00:00Z", display_name: null,
});
const page: ApiQaPage = { room: { code: "ABC123", name: "Workshop", status: "closed", description: null,
  created_at: "2026-09-20T10:00:00Z", opened_at: null, closed_at: null,
  counts: { questions: 4, pending: 1, answered: 1, participants: 3, active: 0 } },
  questions: [question("Waiting", "pending", 90), question("Less popular", "approved", 1), question("Popular", "approved", 8, "Open guidance."),
    question("Answered", "answered", 2, "A host comment.")], next_cursor: null };
describe("FAQ Markdown", () => {
  it("labels answered text Answer and other-status text Host comment", () => {
    expect(roomQaMarkdown(page)).toBe("# Workshop — Q&A\n\nRoom: ABC123\n\n## Answered\n\nVotes: 2 · question_id: `Answered`\n\nAnswer:\n\nA host comment\\.\n\n## Popular\n\nVotes: 8 · question_id: `Popular`\n\nHost comment:\n\nOpen guidance\\.\n\n## Less popular\n\nVotes: 1 · question_id: `Less popular`\n\nNo written answer.\n\n## Waiting\n\nVotes: 90 · Pending moderation · question_id: `Waiting`\n\nNo written answer.\n");
  });
  it("escapes markup, links and images in all authored fields and carries continuation", () => {
    const text = roomQaMarkdown({ ...page, room: { ...page.room, name: "<img src=x>" },
      questions: [question("![image](https://example.com)", "answered", 0, "<script>alert(1)</script>\n**bold**")], next_cursor: "opaque" });
    expect(text).not.toContain("<script>"); expect(text).not.toContain("<img");
    expect(text).toContain("\\!\\[image\\]\\(https://example\\.com\\)");
    expect(text).toContain("&lt;script&gt;alert\\(1\\)&lt;/script&gt;");
    // The footer names the input argument (cursor), not the result field (next_cursor):
    // the schemas are strict, so an agent passing next_cursor gets Invalid tool arguments.
    expect(text).toContain("Call get_room_qa again with cursor set to:\n\nopaque");
    expect(text).not.toContain("next_cursor");
  });
  it("strips C0 and C1 control introducers from authored Markdown and keeps comment lines", () => {
    const text = roomQaMarkdown({ ...page, room: { ...page.room, name: "Work\u0000shop" }, questions: [{
      ...question("Draft\u001b [example]\u009b", "answered", 0, "First\tline\r\nSecond line\nThird line"), id: "sample-id",
    }] });
    expect([...text].some(char => char !== "\n" && /\p{Cc}/u.test(char))).toBe(false);
    expect(text).toContain("# Workshop — Q&A");
    expect(text).toContain("## Draft \\[example\\]");
    expect(text).toContain("First line\n\nSecond line\n\nThird line");
  });
  // Claude hands the model only the text content (2026-12-09: moderate_question and
  // answer_question had no id to take), so the id is in the text, unescaped.
  it("carries each question's id verbatim, so a text-only client can act on it", () => {
    const id = "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f";
    const text = roomQaMarkdown({ ...page, questions: [{ ...question("Ask", "pending", 1), id }] });
    expect(text).toContain(`question_id: \`${id}\``);
  });
});
