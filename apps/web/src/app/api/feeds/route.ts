import { NextResponse } from "next/server";
import { feedsNow } from "@/server/feeds";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET: which of Sylvia's data sources are working, and when each last did. */
export async function GET() {
  return NextResponse.json({ feeds: await feedsNow() }, { headers: { "cache-control": "public, max-age=60" } });
}
