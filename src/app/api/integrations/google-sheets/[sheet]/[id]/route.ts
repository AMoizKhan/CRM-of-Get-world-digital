import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import {
  GoogleSheetsApiError,
  GoogleSheetsConfigError,
  GoogleSheetsConflictError,
  GoogleSheetsNotFoundError,
  getSheetRecordById,
  hasSheetPermission,
  isSheetKey,
  softDeleteSheetRecord,
  updateSheetRecord,
  type ConflictStrategy,
} from "@/lib/google-sheets";

function errorResponse(error: unknown) {
  if (error instanceof GoogleSheetsConflictError) {
    return NextResponse.json(
      {
        ok: false,
        error: error.message,
        conflictId: error.conflictId,
        expectedVersion: error.expectedVersion,
        actualVersion: error.actualVersion,
        actualUpdatedAt: error.actualUpdatedAt,
        serverRecord: error.serverRecord,
      },
      { status: 409 },
    );
  }
  if (error instanceof GoogleSheetsNotFoundError) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 404 });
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

export async function GET(
  request: Request,
  context: { params: Promise<{ sheet: string; id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

  const { sheet, id } = await context.params;
  if (!isSheetKey(sheet)) {
    return NextResponse.json({ ok: false, error: "Unknown spreadsheet key." }, { status: 404 });
  }
  if (!hasSheetPermission(user, sheet, "read")) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  const includeDeleted = new URL(request.url).searchParams.get("includeDeleted") === "true";
  try {
    const { record, attempts } = await getSheetRecordById(sheet, id, { includeDeleted });
    if (!record) return NextResponse.json({ ok: false, error: "Record not found." }, { status: 404 });
    return NextResponse.json({ ok: true, sheet, record, attempts });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ sheet: string; id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

  const { sheet, id } = await context.params;
  if (!isSheetKey(sheet)) {
    return NextResponse.json({ ok: false, error: "Unknown spreadsheet key." }, { status: 404 });
  }
  if (!hasSheetPermission(user, sheet, "update")) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const { expectedVersion, expectedUpdatedAt, conflictStrategy, ...patch } = body;
  try {
    const result = await updateSheetRecord(sheet, id, patch, {
      expectedVersion: typeof expectedVersion === "number" ? expectedVersion : undefined,
      expectedUpdatedAt: typeof expectedUpdatedAt === "string" ? expectedUpdatedAt : undefined,
      conflictStrategy:
        conflictStrategy === "crm_wins" || conflictStrategy === "sheet_wins" || conflictStrategy === "reject"
          ? (conflictStrategy as ConflictStrategy)
          : "reject",
      syncSource: "CRM",
    });
    return NextResponse.json({ ok: true, sheet, ...result });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ sheet: string; id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

  const { sheet, id } = await context.params;
  if (!isSheetKey(sheet)) {
    return NextResponse.json({ ok: false, error: "Unknown spreadsheet key." }, { status: 404 });
  }
  if (!hasSheetPermission(user, sheet, "delete")) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  const versionParam = new URL(request.url).searchParams.get("expectedVersion");
  const expectedVersion = versionParam ? Number(versionParam) : undefined;

  try {
    const result = await softDeleteSheetRecord(sheet, id, {
      expectedVersion: Number.isFinite(expectedVersion) ? expectedVersion : undefined,
      syncSource: "CRM",
    });
    return NextResponse.json({ ok: true, sheet, ...result });
  } catch (error) {
    return errorResponse(error);
  }
}
