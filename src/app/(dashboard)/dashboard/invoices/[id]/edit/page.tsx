import Link from "next/link";
import { notFound } from "next/navigation";
import { InvoiceForm } from "@/app/(dashboard)/dashboard/invoices/invoice-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { isoDate } from "@/lib/dates";
import { money } from "@/lib/money";
import { can } from "@/lib/permissions/access";
import { getInvoice } from "@/lib/services/invoices";
import { clientOptions, projectOptions } from "@/lib/services/options";

function moneyInput(value: { toString(): string }) {
  return money(value.toString()).toFixed(2);
}

export default async function EditInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "invoices.update")) return <Forbidden />;
  const { id } = await params;
  const [invoice, clients, projects] = await Promise.all([getInvoice(user, id), clientOptions(), projectOptions(user)]);
  if (!invoice) notFound();
  const crumbs = [
    { label: "Dashboard", href: "/dashboard" },
    { label: "Invoices", href: "/dashboard/invoices" },
    { label: invoice.number, href: `/dashboard/invoices/${invoice.id}` },
    { label: "Edit" },
  ];
  if (invoice.status !== "DRAFT" && invoice.status !== "SENT") {
    return (
      <div>
        <PageHeader title="Edit invoice" crumbs={crumbs} />
        <div className="rounded-xl border border-border bg-white p-6 shadow-sm">
          <p className="text-sm">Only draft and sent invoices can be edited.</p>
          <Link href={`/dashboard/invoices/${invoice.id}`} className="mt-3 inline-block text-sm font-medium text-primary">
            Back to invoice
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title={`Edit ${invoice.number}`} crumbs={crumbs} />
      <InvoiceForm
        id={invoice.id}
        currency={invoice.currency}
        clients={clients}
        projects={projects}
        initial={{
          clientId: invoice.clientId,
          projectId: invoice.projectId || "",
          issueDate: isoDate(invoice.issueDate),
          dueDate: isoDate(invoice.dueDate),
          discount: moneyInput(invoice.discount),
          taxRate: moneyInput(invoice.taxRate),
          notes: invoice.notes || "",
          status: invoice.status,
          items: invoice.items.map((item) => ({
            description: item.description,
            quantity: moneyInput(item.quantity),
            unitPrice: moneyInput(item.unitPrice),
          })),
        }}
      />
    </div>
  );
}
