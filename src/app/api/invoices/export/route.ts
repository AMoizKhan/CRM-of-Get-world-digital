import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { toCsv } from "@/lib/csv";
import { isoDate } from "@/lib/dates";
import { money } from "@/lib/money";
import { invoicesForExport } from "@/lib/services/invoices";

function cellMoney(value: { toString(): string }) {
  return money(value.toString()).toFixed(2);
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const rows = await invoicesForExport(user);
    const csv = toCsv(
      rows.map((row) => ({
        number: row.number,
        client: row.client.name,
        issued: isoDate(row.issueDate),
        due: isoDate(row.dueDate),
        status: row.status,
        currency: row.currency,
        subtotal: cellMoney(row.subtotal),
        discount: cellMoney(row.discount),
        tax: cellMoney(row.taxAmount),
        total: cellMoney(row.total),
        amountPaid: cellMoney(row.amountPaid),
        balanceDue: cellMoney(row.balanceDue),
      })),
    );
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": "attachment; filename=\"invoices.csv\"",
      },
    });
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
}
