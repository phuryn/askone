import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ select: vi.fn(), limit: vi.fn(), db: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: mock.db }));
import { GET } from "@/app/health/route";

/* What the uptime monitor reads (`uptime-monitoring` skill; `release-gate`
   go-live.md: 200 {"status":"ok","database":"ok"}, otherwise 503). A refactor
   that answered 200 from the catch, or renamed `database`, would leave the gate
   green while the monitor went blind. (2026-11-07, the test-harness adoption
   pass.) */

beforeEach(() => {
  vi.clearAllMocks();
  mock.select.mockReturnValue({ limit: mock.limit });
  mock.db.mockReturnValue({ from: () => ({ select: mock.select }) });
});

describe("/health", () => {
  it.each([[], [{ id: "private" }]].map(data => ({ data })))("answers 200 for a bounded read of $data", async ({ data }) => {
    mock.limit.mockResolvedValue({ error: null, data });
    const response = await GET();
    expect(mock.select).toHaveBeenCalledExactlyOnceWith("id");
    expect(mock.limit).toHaveBeenCalledExactlyOnceWith(1);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", database: "ok" });
  });

  it("answers 503 when the database returns an error or the client throws, and never a row", async () => {
    mock.limit.mockResolvedValue({ error: { message: "permission denied" }, data: null });
    let response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "degraded", database: "unreachable" });

    mock.db.mockImplementation(() => { throw new Error("SUPABASE_URL missing"); });
    response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "degraded", database: "unreachable" });
  });
});
