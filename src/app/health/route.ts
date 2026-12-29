import { NextResponse } from "next/server";
import { db } from "@/lib/db";

/* Staygreen checks database reachability. An empty table is healthy. */

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { error } = await db().from("rooms").select("id").limit(1);
    if (error) throw error;
    return NextResponse.json({ status: "ok", database: "ok" });
  } catch {
    return NextResponse.json({ status: "degraded", database: "unreachable" }, { status: 503 });
  }
}
