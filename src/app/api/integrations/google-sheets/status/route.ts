import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { canAny } from "@/lib/permissions/access";
import { getSyncStatusSnapshot } from "@/lib/google-sheets";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const includeDetails = canAny(user, ["settings.manage", "activity.read"]);
  const snapshot = getSyncStatusSnapshot(includeDetails);
  return NextResponse.json({ ok: true, ...snapshot });
}
