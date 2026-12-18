import { createElement, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { SendAnswers } from "@/components/screens/SendAnswers";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/actions", () => ({ saveQuestionAnswer: vi.fn() }));
vi.mock("react", async importOriginal => {
  const react = await importOriginal<typeof import("react")>();
  return { ...react, useState: vi.fn(react.useState) };
});

it("renders each full public pair as text, even when two questions are identical and panel totals differ", () => {
  const first = "<script>unsafe()</script>" + "x".repeat(900);
  const preview = { answers: 2, people: 1, questions: [
    { question: "When <exactly>?", answer: first },
    { question: "When <exactly>?", answer: "Friday & Saturday" },
  ] };
  vi.mocked(useState<unknown>).mockReturnValueOnce([preview, vi.fn()]);
  const html = renderToStaticMarkup(createElement(SendAnswers, {
    name: "December", code: "ABC123", counts: { answers: 3, people: 2 },
  }));
  expect(html).toContain("Send 3 new answers");
  expect(html).toContain("Send 2 new answers to 1 person?");
  const items = [...html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(match => match[1]);
  expect(items).toHaveLength(2);
  for (const item of items) expect(item).toContain("When &lt;exactly&gt;?");
  expect(items[0]).toContain("&lt;script&gt;unsafe()&lt;/script&gt;" + "x".repeat(900));
  expect(items[1]).toContain("Friday &amp; Saturday");
});
