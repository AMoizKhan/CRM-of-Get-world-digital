import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { renderInvoicePdf, toInvoiceDocument } from "@/lib/pdf/invoice";
import { getInvoice } from "@/lib/services/invoices";
import { companySettings } from "@/lib/services/options";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!can(user, "invoices.read")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  const invoice = await getInvoice(user, id);
  if (!invoice) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const company = await companySettings();
  const bytes = await renderInvoicePdf(toInvoiceDocument({ company, invoice, client: invoice.client }));
  const download = new URL(request.url).searchParams.get("download") === "1";

  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${invoice.number}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Frame-Options": "SAMEORIGIN",
      "Content-Security-Policy": "frame-ancestors 'self'",
    },
  });
}
