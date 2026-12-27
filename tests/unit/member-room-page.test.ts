import { beforeEach, describe, expect, it, vi } from "vitest";
import { BRAND_PRESETS, brandScale } from "@/lib/brand-scale";

// Real query parsing at the member route; room reads, verified session, QR,
// provider configuration and rendering are mocked. No anonymous bootstrap runs.
const mocks = vi.hoisted(() => ({ caller: vi.fn(), view: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "dark" }) }),
  headers: async () => new Headers({ "x-nonce": "test-nonce" }),
}));
vi.mock("@/lib/session", () => ({ currentCaller: mocks.caller }));
vi.mock("@/lib/rooms", () => ({ hostRoomView: mocks.view }));
vi.mock("@/lib/close-email", () => ({ recipientHash: () => "recipient" }));
vi.mock("@/lib/mail", () => ({ emailConfigured: () => false }));
vi.mock("@/lib/db", () => ({ db: () => { throw new Error("Unexpected receipt query"); } }));
vi.mock("@/lib/qr", () => ({ joinCode: async (url: string) => ({ url, path: "", size: 21, quiet: 4, png: "" }) }));
vi.mock("@/lib/request", () => ({ requestOrigin: async () => "https://askone.example" }));
vi.mock("@/components/screens/HostRoom", () => ({ HostRoom: () => null }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("not-found"); },
  redirect: (path: string) => { throw new Error(`redirect:${path}`); },
}));
import HostRoomPage, { generateViewport } from "@/app/rooms/[code]/page";

const cursor = JSON.stringify({ bucket: 1, pin: 1, score: -1, time: "123", id: "00000000-0000-4000-8000-000000000001" });
beforeEach(() => {
  vi.clearAllMocks();
  mocks.caller.mockResolvedValue({ userId: "user-a", orgId: "org-a", orgRole: "org:moderator" });
  mocks.view.mockResolvedValue({ room: { code: "ABC123", status: "open" }, workspace: { canManage: false }, questions: [], surveys: [], report: null, nextCursor: null });
});

describe("member route view query", () => {
  it.each([
    { query: undefined, expected: "moderate" },
    { query: "audience", expected: "audience" },
    { query: "answered", expected: "answered" },
    { query: "other", expected: "moderate" },
    { query: ["audience", "moderate"], expected: "moderate" },
  ])("maps only a single audience value: $query", async ({ query, expected }) => {
    const page = await HostRoomPage({ params: Promise.resolve({ code: "ABC123" }), searchParams: Promise.resolve({ view: query, sort: "recent", cursor }) });
    expect(mocks.view).toHaveBeenCalledExactlyOnceWith("ABC123", { sort: "recent", cursor }, expected);
    expect(page.props.children[1].props).toMatchObject({ view: expected, options: { sort: "recent", cursor } });
  });

  it.each(["moderate", "audience", "answered"] as const)("discards the other view's cursor before reading %s", async view => {
    const fromView = view === "moderate" ? "audience" : "moderate";
    const tagged = JSON.stringify({ ...JSON.parse(cursor), view: fromView });
    const page = await HostRoomPage({ params: Promise.resolve({ code: "ABC123" }), searchParams: Promise.resolve({ view, sort: "top", cursor: tagged }) });
    expect(mocks.view).toHaveBeenCalledExactlyOnceWith("ABC123", { sort: "top", cursor: null }, view);
    expect(page.props.children[1].props).toMatchObject({ view, options: { sort: "top", cursor: null } });
  });

  it("keeps Earlier behind the same member read", async () => {
    const history = JSON.stringify({ sessionStartedAt: "2026-12-11T09:00:00Z", createdAt: "2026-12-11T09:01:00Z",
      sessionId: "00000000-0000-4000-8000-000000000002", id: "00000000-0000-4000-8000-000000000001" });
    const props = { params: Promise.resolve({ code: "ABC123" }), searchParams: Promise.resolve({ view: "earlier", cursor: history }) };
    await HostRoomPage(props);
    expect(mocks.view).toHaveBeenCalledExactlyOnceWith("ABC123", { sort: "top", cursor: history }, "earlier");
    mocks.view.mockResolvedValue(null);
    await expect(HostRoomPage(props)).rejects.toThrow("not-found");
  });

  it("keeps audience mode behind a verified member session", async () => {
    mocks.caller.mockResolvedValue(null);
    await expect(HostRoomPage({ params: Promise.resolve({ code: "ABC123" }), searchParams: Promise.resolve({ view: "audience" }) })).rejects.toThrow("redirect:/sign-in");
    expect(mocks.view).not.toHaveBeenCalled();
  });

  it("keeps missing and unauthorized room views at 404", async () => {
    mocks.view.mockResolvedValue(null);
    const props = { params: Promise.resolve({ code: "ABC123" }), searchParams: Promise.resolve({ view: "audience" }) };
    await expect(HostRoomPage(props)).rejects.toThrow("not-found");
    await expect(generateViewport(props)).resolves.toEqual({});
  });

  it("renders a nonced palette and matching viewport on the moderator's room", async () => {
    const brand = brandScale(BRAND_PRESETS.grape);
    mocks.view.mockResolvedValue({ ...(await mocks.view()), brand });
    const props = { params: Promise.resolve({ code: "ABC123" }), searchParams: Promise.resolve({}) };
    const page = await HostRoomPage(props);
    const style = page.props.children[0];
    expect(await style.type(style.props)).toMatchObject({
      type: "style", props: { nonce: "test-nonce", children: expect.stringContaining(brand.dark.tokens["--house"]) },
    });
    await expect(generateViewport(props)).resolves.toEqual({ colorScheme: "dark", themeColor: brand.dark.tokens["--house"] });
  });
});
