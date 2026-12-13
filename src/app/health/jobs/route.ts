import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { zoomExpiryHealth } from "@/lib/job-health";

/* The scheduled cleanup's witness (`uptime-monitoring` and `supabase-production`,
   v1.6.0; owner list C7 of the `2026-11-07` adoption pass). `askone-zoom-expiry`
   is a `pg_cron` job inside the database: it deletes closed anonymous rooms seven
   days after they close, which `/privacy` promises, and nothing outside the
   database noticed when it stopped. Each successful run records its 15-minute
   slot in `job_runs` (`run_zoom_expiry`, in the same transaction as the work, so
   a failed run leaves no row). This route answers 503 once the newest slot is
   older than the stale limit, or an organization purge deadline has been
   missed by more than two hours. That also catches a job that runs without
   draining its backlog.

   A separate route, not a field of `/health`: the public status page watches
   `/health`, and a stalled cleanup is not the site being down. */

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { data, error } = await db().rpc("cleanup_job_health").single();
    if (error) throw error;
    const health = zoomExpiryHealth(data.zoom_expiry_slot, Date.now());
    const overdue = data.organization_purge_overdue;
    const ok = health.ok && !overdue;
    return NextResponse.json({ ...health.body, status: ok ? "ok" : "stale", organizationPurge: { overdue } },
      { status: ok ? 200 : 503 });
  } catch {
    return NextResponse.json({ status: "degraded", database: "unreachable" }, { status: 503 });
  }
}
