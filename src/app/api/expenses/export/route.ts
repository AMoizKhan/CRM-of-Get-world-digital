import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { toCsv } from "@/lib/csv";
import { isoDate } from "@/lib/dates";
import { money } from "@/lib/money";
import { expensesForExport } from "@/lib/services/expenses";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const rows = await expensesForExport(user);
    const csv = toCsv(
      rows.map((row) => ({
        title: row.title,
        category: row.category,
        amount: money(row.amount.toString()).toFixed(2),
        date: isoDate(row.date),
        method: row.method,
        description: row.description || "",
        archived: isoDate(row.archivedAt),
      })),
    );
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": "attachment; filename=\"expenses.csv\"",
      },
    });
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
}
