import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { advanceRoomAiReview } from "@/app/actions";
import { RoomAiReview } from "@/components/screens/RoomAiReview";

vi.mock("react", async importOriginal => ({
  ...await importOriginal<typeof import("react")>(),
  useEffect: vi.fn(),
}));
vi.mock("@clerk/nextjs", () => ({
  useAuth: () => ({ isSignedIn: true, getToken: vi.fn().mockResolvedValue("member-token") }),
}));
vi.mock("@/app/actions", () => ({ advanceRoomAiReview: vi.fn() }));
vi.mock("@/components/kit", () => ({ PanelNote: () => null, PanelPane: () => null }));

const code = "ABC123";
const progress = { batch: "2026-12-13T10:00:00Z", total: 1, remaining: 1 };
const advance = vi.mocked(advanceRoomAiReview);
let page: EventTarget & { visibilityState: DocumentVisibilityState };
let cleanup: (() => void) | void;

beforeEach(() => {
  vi.useFakeTimers();
  advance.mockReset();
  page = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
  vi.stubGlobal("document", page);
});

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function showReview() {
  vi.mocked(useEffect).mockImplementationOnce(effect => { cleanup = effect(); });
  RoomAiReview({ code, progress });
  await vi.advanceTimersByTimeAsync(0);
  expect(advance).toHaveBeenCalledExactlyOnceWith(code, progress.batch);
}

async function expectNextReviewAfter(delay: number) {
  const calls = advance.mock.calls.length;
  await vi.advanceTimersByTimeAsync(delay - 1);
  expect(advance).toHaveBeenCalledTimes(calls);
  await vi.advanceTimersByTimeAsync(1);
  expect(advance).toHaveBeenCalledTimes(calls + 1);
}

describe("waiting-question AI review driver", () => {
  it("returns to the three-second pace when the console takes over a claim", async () => {
    advance.mockResolvedValueOnce({ outcome: "idle" }).mockResolvedValue({ outcome: "reviewed" });
    await showReview();
    await expectNextReviewAfter(15_000);
    await expectNextReviewAfter(3_000);
    await expectNextReviewAfter(3_000);
  });

  it("checks only every 15 seconds while another console holds the claim", async () => {
    advance.mockResolvedValueOnce({ outcome: "empty" }).mockResolvedValue({ outcome: "idle" });
    await showReview();
    await expectNextReviewAfter(15_000);
    await expectNextReviewAfter(15_000);
    advance.mockResolvedValue({ outcome: "empty" });
    await expectNextReviewAfter(15_000);
    await expectNextReviewAfter(15_000);
  });

  it("keeps the three-second pace after a blocklisted question is left for a person", async () => {
    advance.mockResolvedValue({ outcome: "blocklisted" });
    await showReview();
    await expectNextReviewAfter(3_000);
  });

  it("stops a hidden console immediately when the review ends, including on tab return", async () => {
    page.visibilityState = "hidden";
    advance.mockResolvedValue({ outcome: "ended" });
    await showReview();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(advance).toHaveBeenCalledTimes(1);
    page.visibilityState = "visible";
    page.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(advance).toHaveBeenCalledTimes(1);
  });

  it("allows exactly one idle recheck after an empty read in a hidden console", async () => {
    page.visibilityState = "hidden";
    advance.mockResolvedValue({ outcome: "empty" });
    await showReview();
    await expectNextReviewAfter(15_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(advance).toHaveBeenCalledTimes(2);
  });

  it.each(["refusal", "error"] as const)("backs off on %s and caps the delay", async failure => {
    if (failure === "refusal") advance.mockResolvedValue({ error: "Please wait" });
    else advance.mockRejectedValue(new Error("Request failed"));
    await showReview();
    page.visibilityState = "hidden";
    page.dispatchEvent(new Event("visibilitychange"));
    page.visibilityState = "visible";
    page.dispatchEvent(new Event("visibilitychange"));
    await expectNextReviewAfter(30_000);
    await expectNextReviewAfter(60_000);
    advance.mockResolvedValue({ outcome: "reviewed" });
    await expectNextReviewAfter(60_000);
    await expectNextReviewAfter(3_000);
  });

  it("reviews an undone decision after an empty read while the same batch is shown", async () => {
    advance.mockResolvedValueOnce({ outcome: "empty" });
    await showReview();
    await vi.advanceTimersByTimeAsync(2_000);
    // Undo restores eligibility before the page poll removes this batch.
    advance.mockResolvedValueOnce({ outcome: "reviewed" }).mockResolvedValue({ outcome: "empty" });
    await expectNextReviewAfter(13_000);
    expect(advance).toHaveBeenNthCalledWith(2, code, progress.batch);
    await expectNextReviewAfter(3_000);
    await expectNextReviewAfter(15_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(advance).toHaveBeenCalledTimes(4);
  });
});
