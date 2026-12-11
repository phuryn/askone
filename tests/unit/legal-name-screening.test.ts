import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MODERATION_BLOCKLIST } from "@/lib/moderation-blocklist";

/* Both legal pages describe display-name screening, and a pair that states one
   claim twice drifts unless its agreement is pinned (`AGENTS.md § 1.6`). The
   blocklist changed what is true: a listed name is refused before anything is
   sent anywhere, and it is never punished. Read as rendered text, not markup. */
const text = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8")
  .replace(/<[^>]+>/g, "").replace(/\{"\s*"\}/g, " ").replace(/\s+/g, " ");

describe("legal pages on display-name screening", () => {
  const privacy = text("src/app/privacy/page.tsx");
  const terms = text("src/app/terms/page.tsx");

  it("both say a short list of known offensive words is checked, whenever a list exists", () => {
    expect(MODERATION_BLOCKLIST.length).toBeGreaterThan(0);
    expect(privacy).toContain("short list of offensive words");
    expect(terms).toContain("short list of known offensive words");
  });

  it("privacy says a match is sent nowhere, and neither page makes it a 24-hour block", () => {
    expect(privacy).toContain("a match is refused and sent nowhere");
    expect(privacy).toContain("a list match, an uncertain result or a provider failure only refuses that attempt");
    expect(terms).toMatch(/short list of known offensive words, an uncertain result, or a check we cannot reach simply refuses/);
  });

  // The name prompt rejects mild insults under a professional frame
  // (`src/lib/moderation-ai.ts`, owner 2026-09-25), and a confident reject
  // blocks. "Offensive" alone would under-describe what earns the block.
  // The same list holds an AI room's question for a person without sending it
  // (`src/app/actions.ts`): privacy owes the "sent nowhere", terms the hold.
  it("both say a listed question in an AI room waits for a person", () => {
    expect(privacy).toContain("A question using a word on our short list of offensive words the AI is known to miss is sent nowhere and waits for a moderator instead.");
    expect(terms).toContain("holds uncertain questions, and any using a word on our short list of known offensive words, for a person");
  });

  it("both name the same grounds for the 24-hour block", () => {
    const grounds = "A confident finding that a name is offensive or insulting removes";
    expect(privacy).toContain(grounds);
    expect(terms).toContain(grounds);
  });
});

describe("legal pages on word-cloud screening", () => {
  it("discloses screening in all modes and limits what the providers receive", () => {
    const privacy = text("src/app/privacy/page.tsx");
    const terms = text("src/app/terms/page.tsx");
    expect(privacy).toContain("word-cloud responses in every room, whatever question moderation the host selected");
    expect(privacy).toContain("send no text to the providers if it matches");
    expect(privacy).toContain("send the response text by itself to OpenRouter and TypeSafe");
    expect(privacy).toContain("send no survey question, room name, description, participant identifier, cookie or IP address with it");
    expect(terms).toContain("word-cloud responses are screened in every room");
    expect(terms).toContain("A refusal affects only that response.");
  });
});
