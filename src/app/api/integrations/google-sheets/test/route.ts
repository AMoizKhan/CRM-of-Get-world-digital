import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { isSheetKey, testAllSheetConnections, testSheetConnection } from "@/lib/google-sheets";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  if (!can(user, "settings.manage")) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  let body: { sheet?: string } = {};
  try {
    body = (await request.json()) as { sheet?: string };
  } catch {
    body = {};
  }

  if (body.sheet) {
    if (!isSheetKey(body.sheet)) {
      return NextResponse.json({ ok: false, error: "Invalid spreadsheet key." }, { status: 400 });
    }
    const result = await testSheetConnection(body.sheet);
    return NextResponse.json({ ok: result.connected, result }, { status: result.connected ? 200 : 502 });
  }

  const report = await testAllSheetConnections();
  return NextResponse.json(report, { status: report.ok ? 200 : 207 });
}
