import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  GoogleSheetsApiError,
  GoogleSheetsConfigError,
  GoogleSheetsDuplicateError,
  createSheetRecord,
  hasSheetPermission,
  isSheetKey,
  listSheetRecords,
} from "@/lib/google-sheets";

function errorResponse(error: unknown) {
  if (error instanceof GoogleSheetsDuplicateError) {
    return NextResponse.json({ ok: false, error: error.message, recordId: error.recordId }, { status: 409 });
  }
  if (error instanceof GoogleSheetsConfigError) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 503 });
  }
  if (error instanceof GoogleSheetsApiError) {
    return NextResponse.json({ ok: false, error: error.message }, { status: error.status >= 500 ? 502 : error.status });
  }
  const message = error instanceof Error ? error.message : "Request failed.";
  return NextResponse.json({ ok: false, error: message }, { status: 400 });
}

export async function GET(request: Request, context: { params: Promise<{ sheet: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

  const { sheet } = await context.params;
  if (!isSheetKey(sheet)) {
    return NextResponse.json({ ok: false, error: "Unknown spreadsheet key." }, { status: 404 });
  }
  if (!hasSheetPermission(user, sheet, "read")) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const sp = url.searchParams;
  try {
    const result = await listSheetRecords(sheet, {
      q: sp.get("q") || undefined,
      status: sp.get("status") || undefined,
      recordType: sp.get("recordType") || undefined,
      clientId: sp.get("clientId") || undefined,
      projectId: sp.get("projectId") || undefined,
      environment: sp.get("environment") || undefined,
      includeDeleted: sp.get("includeDeleted") === "true",
      page: sp.get("page") ? Number(sp.get("page")) : 1,
      pageSize: sp.get("pageSize") ? Number(sp.get("pageSize")) : 25,
    });
    return NextResponse.json({ ok: true, sheet, ...result });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request, context: { params: Promise<{ sheet: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

  const { sheet } = await context.params;
  if (!isSheetKey(sheet)) {
    return NextResponse.json({ ok: false, error: "Unknown spreadsheet key." }, { status: 404 });
  }
  if (!hasSheetPermission(user, sheet, "create")) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  try {
    const result = await createSheetRecord(sheet, body, { syncSource: "CRM" });
    return NextResponse.json({ ok: true, sheet, ...result }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
