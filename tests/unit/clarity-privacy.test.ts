import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/script", () => ({
  default: ({ id, children }: { id: string; children?: ReactNode }) => createElement("script", { id }, children),
}));
vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("analytics disclosure", () => {
  it.each(["", "test_clarity"])("describes the recorder only when configured as %j", async project => {
    vi.stubEnv("NEXT_PUBLIC_CLARITY_PROJECT_ID", project);
    const { default: PrivacyPage } = await import("@/app/privacy/page");
    const { Clarity, CLARITY_PROJECT_ID } = await import("@/components/Clarity");
    const privacy = renderToStaticMarkup(createElement(PrivacyPage));
    const tag = renderToStaticMarkup(createElement(Clarity, { projectId: CLARITY_PROJECT_ID }));
    if (project) {
      expect(tag).toContain('id="clarity"');
      expect(privacy).toContain("Microsoft Clarity");
      const analytics = privacy.match(/<h2>Analytics<\/h2>([\s\S]*?)<p data-usage-log=/)?.[1]?.replace(/<[^>]*>/g, "").replace(/\s+/g, " ");
      expect(analytics).toMatch(/public and signed-in/i);
      expect(analytics).toMatch(/without cookies/i);
      expect(analytics).toMatch(/mask.{0,80}text you enter.{0,60}text displayed/i);
      expect(analytics).toMatch(/questions.{0,100}member and billing/i);
      expect(analytics).toMatch(/page title and address.{0,90}referring address.{0,100}links you click/i);
      expect(analytics).toMatch(/room codes.{0,40}campaign tags/i);
      // Microsoft says Clarity "operates as a data controller" (Clarity FAQ, read 2026-12-11), so the
      // processor sentence must not cover it.
      expect(privacy).toMatch(/Microsoft Clarity<\/strong> acts as a controller/);
      expect(privacy).toContain("Except Microsoft Clarity, each is a processor");
    } else {
      expect(tag).toBe("");
      expect(privacy).not.toContain("Microsoft Clarity");
      expect(privacy).toContain("Each is a processor");
    }
    expect(privacy).toContain("API and MCP usage log");
    expect(privacy).not.toContain('id="clarity"');
  });

});
