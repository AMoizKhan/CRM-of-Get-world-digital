import { NextResponse } from "next/server";
import { authorize } from "@/lib/auth/session";
import { testOutreachSmtp } from "@/lib/services/outreach";

export async function POST() {
  const auth = await authorize("outreach.manage");
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: 403 });
  }

  const result = await testOutreachSmtp(auth.user);
  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}
