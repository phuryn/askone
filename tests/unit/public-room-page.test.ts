import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ view: vi.fn(), demo: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: () => { throw new Error("Offer assignment must not read cookies."); },
}));
vi.mock("@/lib/rooms", () => ({ audienceRoomPage: mocks.view }));
vi.mock("@/lib/visitor", () => { throw new Error("Only room data reads need visitor identity."); });
vi.mock("@/lib/demo-config", () => ({ demoRoomCode: mocks.demo }));
vi.mock("@/components/screens/RoomPage", () => ({ RoomPage: () => null }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("not-found"); },
}));

import PublicRoomPage from "@/app/r/[code]/page";

const cursor = JSON.stringify({
  bucket: 1,
  pin: 1,
  score: -1,
  time: "123",
  id: "00000000-0000-4000-8000-000000000001",
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.demo.mockReturnValue(null);
  mocks.view.mockResolvedValue({ follow: "check", feed: {
    room: { code: "ABC123" },
    questions: [],
    survey: null,
    surveys: [],
    nextCursor: null,
    visitorName: null,
    hasVisitorCookie: true,
    banned: false,
    banExpiresAt: null,
    waitingOnModeration: 0,
    answeredCount: 3,
  } });
});

describe("public room question view query", () => {
  const cases: { query: string | string[] | undefined; expected: "audience" | "answered" }[] = [
    { query: undefined, expected: "audience" },
    { query: "audience", expected: "audience" },
    { query: "answered", expected: "answered" },
    { query: "queue", expected: "audience" },
    { query: ["answered", "audience"], expected: "audience" },
  ];

  it.each(cases)("maps only the public answered value: $query", async ({ query, expected }) => {
    const page = await PublicRoomPage({
      params: Promise.resolve({ code: "ABC123" }),
      searchParams: Promise.resolve({ view: query, sort: "recent", cursor }),
    });
    expect(mocks.view).toHaveBeenCalledExactlyOnceWith("ABC123", { sort: "recent", cursor }, expected);
    expect(page.props).toMatchObject({ view: expected, followMode: "check", initialFeed: { answeredCount: 3, surveys: [], hasVisitorCookie: true },
      offer: "plugins", options: { sort: "recent", cursor } });
  });

  it.each(["audience", "answered"] as const)("discards the other public view's cursor before reading %s", async view => {
    const tagged = JSON.stringify({ ...JSON.parse(cursor), view: view === "audience" ? "answered" : "audience" });
    const page = await PublicRoomPage({
      params: Promise.resolve({ code: "ABC123" }),
      searchParams: Promise.resolve({ view, sort: "top", cursor: tagged }),
    });
    expect(mocks.view).toHaveBeenCalledExactlyOnceWith("ABC123", { sort: "top", cursor: null }, view);
    expect(page.props.options.cursor).toBeNull();
  });

  it("gives a branded browser room no offer", async () => {
    mocks.view.mockResolvedValueOnce({ feed: { room: { code: "ABC123", branded: true } } });
    const page = await PublicRoomPage({ params: Promise.resolve({ code: "ABC123" }), searchParams: Promise.resolve({}) });
    expect(page.props.offer).toBeUndefined();
  });

  it("uses the canonical room code to keep the demo out of the offer", async () => {
    mocks.demo.mockReturnValue("ABC123");
    const page = await PublicRoomPage({ params: Promise.resolve({ code: "abc123" }), searchParams: Promise.resolve({}) });
    expect(page.props.offer).toBeUndefined();
  });

  it.each([false, true])("shows the plugins on every render with hasVisitorCookie=%s, whatever the URL asks", async hasVisitorCookie => {
    for (let render = 0; render < 3; render++) {
      mocks.view.mockResolvedValueOnce({ feed: { room: { code: "ABC123", status: "open", branded: false }, hasVisitorCookie } });
      const page = await PublicRoomPage({
        params: Promise.resolve({ code: "ABC123" }),
        searchParams: Promise.resolve({ offer: "today" }),
      });
      expect(page.props.offer).toBe("plugins");
    }
  });
});
