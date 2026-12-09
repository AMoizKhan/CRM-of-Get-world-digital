import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { toCsv } from "@/lib/csv";
import { isoDate } from "@/lib/dates";
import { clientsForExport } from "@/lib/services/clients";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const rows = await clientsForExport(user);
    const csv = toCsv(
      rows.map((row) => ({
        name: row.name,
        company: row.companyName,
        email: row.email,
        phone: row.phone,
        city: row.city,
        country: row.country,
        status: row.status,
        type: row.type,
        created: isoDate(row.createdAt),
      })),
    );
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": "attachment; filename=\"clients.csv\"",
      },
    });
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
}
