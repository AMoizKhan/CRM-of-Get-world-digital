import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { toCsv } from "@/lib/csv";
import { isoDate } from "@/lib/dates";
import { money } from "@/lib/money";
import { paymentsForExport } from "@/lib/services/payments";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const rows = await paymentsForExport(user);
    const csv = toCsv(
      rows.map((row) => ({
        reference: row.reference,
        client: row.client.name,
        invoice: row.invoice?.number || "",
        amount: money(row.amount.toString()).toFixed(2),
        currency: row.invoice?.currency || "",
        method: row.method,
        status: row.status,
        paid: isoDate(row.paidAt),
        notes: row.notes || "",
      })),
    );
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": "attachment; filename=\"payments.csv\"",
      },
    });
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
}
