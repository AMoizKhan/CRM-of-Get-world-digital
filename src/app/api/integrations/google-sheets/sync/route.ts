import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import {
  SHEET_KEYS,
  hasSheetPermission,
  isSheetConfigured,
  isSheetKey,
  pullSheetFromGoogle,
  pushAllSupabaseToGoogleSheet,
  resolveSyncConflict,
} from "@/lib/google-sheets";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: {
    action?: "pull" | "push" | "resolve_conflict";
    sheet?: string;
    forceSheetWins?: boolean;
    conflictId?: string;
    resolution?: "crm_wins" | "sheet_wins" | "dismissed";
  };
  try {
    body = await request.json();
  } catch {
    body = { action: "pull" };
  }

  if (body.action === "resolve_conflict") {
    if (!can(user, "settings.manage")) {
      return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
    }
    if (!body.conflictId || !body.resolution) {
      return NextResponse.json({ ok: false, error: "conflictId and resolution are required." }, { status: 400 });
    }
    try {
      const resolved = await resolveSyncConflict(body.conflictId, body.resolution);
      return NextResponse.json({ ok: true, conflict: resolved });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to resolve conflict.";
      return NextResponse.json({ ok: false, error: message }, { status: 400 });
    }
  }

  if (body.sheet) {
    if (!isSheetKey(body.sheet)) {
      return NextResponse.json({ ok: false, error: "Invalid spreadsheet key." }, { status: 400 });
    }
    const permAction = body.action === "push" ? "update" : "read";
    if (!hasSheetPermission(user, body.sheet, permAction)) {
      return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
    }
    try {
      const result =
        body.action === "push"
          ? await pushAllSupabaseToGoogleSheet(body.sheet)
          : await pullSheetFromGoogle(body.sheet, { forceSheetWins: Boolean(body.forceSheetWins) });
      return NextResponse.json({ ok: true, result });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Sync failed.";
      return NextResponse.json({ ok: false, error: message }, { status: 502 });
    }
  }

  if (!can(user, "settings.manage")) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  const results = [];
  for (const key of SHEET_KEYS) {
    if (!isSheetConfigured(key)) {
      results.push({ sheetKey: key, ok: false, skipped: true, error: "Not configured" });
      continue;
    }
    try {
      const res =
        body.action === "push"
          ? await pushAllSupabaseToGoogleSheet(key)
          : await pullSheetFromGoogle(key, { forceSheetWins: Boolean(body.forceSheetWins) });
      results.push({ ok: true, ...res });
    } catch (error) {
      results.push({
        sheetKey: key,
        ok: false,
        error: error instanceof Error ? error.message : "Sync failed.",
      });
    }
  }

  const activeResults = results.filter((r) => !("skipped" in r && r.skipped));
  const allOk = activeResults.length > 0 && activeResults.every((r) => r.ok);
  return NextResponse.json({ ok: allOk, results }, { status: allOk ? 200 : 207 });
}
