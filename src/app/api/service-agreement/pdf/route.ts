import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { can, canAny } from "@/lib/permissions/access";
import {
  buildServiceAgreementDocument,
  renderServiceAgreementPdf,
} from "@/lib/pdf/service-agreement";
import { getClient } from "@/lib/services/clients";
import { getInvoice } from "@/lib/services/invoices";
import { companySettings } from "@/lib/services/options";
import { getProject } from "@/lib/services/projects";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canAny(user, ["clients.read", "projects.read", "projects.read.assigned", "invoices.read"])) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const sp = new URL(request.url).searchParams;
  const clientId = sp.get("clientId")?.trim() || "";
  const projectId = sp.get("projectId")?.trim() || "";
  const invoiceId = sp.get("invoiceId")?.trim() || "";
  const download = sp.get("download") === "1";

  const company = await companySettings();

  let invoice = null;
  let project = null;
  let client = null;

  if (invoiceId) {
    if (!can(user, "invoices.read")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    invoice = await getInvoice(user, invoiceId);
    if (!invoice) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });
    client = invoice.client;
    if (invoice.projectId && canAny(user, ["projects.read", "projects.read.assigned"])) {
      project = await getProject(user, invoice.projectId);
    }
  } else if (projectId) {
    if (!canAny(user, ["projects.read", "projects.read.assigned"])) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    project = await getProject(user, projectId);
    if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
    client = can(user, "clients.read") ? (await getClient(user, project.clientId)) ?? project.client : project.client;
  } else if (clientId) {
    if (!can(user, "clients.read")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    client = await getClient(user, clientId);
    if (!client) return NextResponse.json({ error: "Client not found" }, { status: 404 });
  } else {
    return NextResponse.json({ error: "Provide clientId, projectId, or invoiceId." }, { status: 400 });
  }

  const docData = buildServiceAgreementDocument({
    company,
    client,
    project,
    invoice,
  });
  const bytes = await renderServiceAgreementPdf(docData);
  const safeName = docData.agreementNumber.replace(/[^\w.-]+/g, "-");

  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Frame-Options": "SAMEORIGIN",
      "Content-Security-Policy": "frame-ancestors 'self'",
    },
  });
}
