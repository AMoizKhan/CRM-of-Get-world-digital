import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import {
  MODULE_IMPORT_PERMISSION,
  MODULE_REVALIDATE_PATHS,
  importModuleRows,
} from "@/lib/import/importer";
import {
  MODULE_TEMPLATES,
  buildSampleExcelBuffer,
  isImportModule,
  parseImportFile,
} from "@/lib/import/parser";

const MAX_FILE_BYTES = 10 * 1024 * 1024;

export async function GET(request: Request, context: { params: Promise<{ module: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

  const { module: mod } = await context.params;
  if (!isImportModule(mod)) {
    return NextResponse.json({ ok: false, error: "Unsupported module." }, { status: 404 });
  }
  if (!can(user, MODULE_IMPORT_PERMISSION[mod])) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  const format = new URL(request.url).searchParams.get("format") || "xlsx";
  const tpl = MODULE_TEMPLATES[mod];

  if (format === "json") {
    const body = JSON.stringify([tpl.sample], null, 2);
    return new NextResponse(body, {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="${mod}-sample.json"`,
      },
    });
  }

  const buf = await buildSampleExcelBuffer(mod);
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${mod}-template.xlsx"`,
    },
  });
}

export async function POST(request: Request, context: { params: Promise<{ module: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

  const { module: mod } = await context.params;
  if (!isImportModule(mod)) {
    return NextResponse.json({ ok: false, error: "Unsupported module." }, { status: 404 });
  }
  if (!can(user, MODULE_IMPORT_PERMISSION[mod])) {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "Upload a file using multipart/form-data." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size <= 0) {
    return NextResponse.json({ ok: false, error: "Choose a JSON, Excel (.xlsx), or CSV file to import." }, { status: 400 });
  }
  if (file.size > MAX_FILE_BYTES) {
    return NextResponse.json({ ok: false, error: "File size must be under 10 MB." }, { status: 400 });
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const rows = await parseImportFile(file.name, buffer);
    const summary = await importModuleRows(user, mod, rows);

    if (summary.imported > 0) {
      for (const p of MODULE_REVALIDATE_PATHS[mod]) {
        revalidatePath(p);
      }
    }

    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not import the file.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}
