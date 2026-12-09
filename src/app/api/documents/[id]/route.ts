import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { readStoredFile } from "@/lib/files";
import { getDocumentFileMeta } from "@/lib/services/documents";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  try {
    const meta = await getDocumentFileMeta(user, id);
    if (!meta) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const buffer = await readStoredFile(meta.storedName);
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": meta.mimeType,
        "Content-Disposition": `inline; filename="${meta.originalName.replaceAll('"', "")}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
}