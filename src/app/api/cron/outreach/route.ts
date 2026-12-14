import { NextResponse } from "next/server";
import { runDailyOutreachBatch, runFollowUpOutreachBatch } from "@/lib/services/outreach";

async function handleCron(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const header = request.headers.get("authorization");
  if (!secret || header !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const [daily, followup] = await Promise.all([
    runDailyOutreachBatch({ ignoreEnabledFlag: false }),
    runFollowUpOutreachBatch({ ignoreEnabledFlag: false }),
  ]);

  return NextResponse.json({
    ok: true,
    ranAt: new Date().toISOString(),
    daily,
    followup,
  });
}

export async function POST(request: Request) {
  return handleCron(request);
}

export async function GET(request: Request) {
  return handleCron(request);
}
