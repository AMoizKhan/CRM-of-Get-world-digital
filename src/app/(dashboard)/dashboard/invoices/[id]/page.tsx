import Link from "next/link";
import { notFound } from "next/navigation";
import { cancelInvoiceAction, deleteInvoiceAction } from "@/actions/invoices";
import { EmailInvoiceButton } from "@/app/(dashboard)/dashboard/invoices/email-invoice-button";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { DataTable } from "@/components/layout/data-table";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { PdfPreviewActions } from "@/components/pdf/pdf-preview-actions";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { labelize } from "@/lib/format";
import { formatMoney, money } from "@/lib/money";
import { can } from "@/lib/permissions/access";
import { getInvoice } from "@/lib/services/invoices";

export default async function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "invoices.read")) return <Forbidden />;
  const { id } = await params;
  const invoice = await getInvoice(user, id);
  if (!invoice) notFound();
  const editable = invoice.status === "DRAFT" || invoice.status === "SENT";

  return (
    <div>
      <PageHeader
        title={invoice.number}
        description={invoice.client.companyName || invoice.client.name}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Invoices", href: "/dashboard/invoices" }, { label: invoice.number }]}
        action={
          <div className="flex flex-wrap items-center gap-3">
            <PdfPreviewActions
              previewUrl={`/api/invoices/${invoice.id}/pdf`}
              downloadUrl={`/api/invoices/${invoice.id}/pdf?download=1`}
              label="Invoice PDF"
              modalTitle={`Invoice ${invoice.number}`}
              variant="primary"
            />
            <PdfPreviewActions
              previewUrl={`/api/service-agreement/pdf?invoiceId=${invoice.id}`}
              downloadUrl={`/api/service-agreement/pdf?invoiceId=${invoice.id}&download=1`}
              label="Agreement"
              modalTitle={`Service Agreement · ${invoice.client.companyName || invoice.client.name}`}
            />
            {invoice.client.email && can(user, "invoices.update") ? <EmailInvoiceButton id={invoice.id} /> : null}
            {can(user, "payments.create") && invoice.status !== "CANCELLED" ? (
              <Link href={`/dashboard/payments/new?invoiceId=${invoice.id}&clientId=${invoice.clientId}`} className="inline-flex h-10 items-center rounded-lg border border-border bg-white px-4 text-sm font-medium">
                Record payment
              </Link>
            ) : null}
            {editable && can(user, "invoices.update") ? (
              <Link href={`/dashboard/invoices/${invoice.id}/edit`} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Edit
              </Link>
            ) : null}
            {invoice.status !== "CANCELLED" && can(user, "invoices.update") ? (
              <ConfirmButton label="Cancel invoice" confirm="Cancel this invoice? It stays on file and cannot receive new payments." action={cancelInvoiceAction.bind(null, invoice.id)} />
            ) : null}
            {can(user, "invoices.update") ? (
              <ConfirmButton
                label="Delete"
                confirm={`Permanently delete invoice ${invoice.number}? Any linked payments will remain on file unlinked.`}
                action={deleteInvoiceAction.bind(null, invoice.id)}
                redirectTo="/dashboard/invoices"
              />
            ) : null}
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Details</h2>
            <StatusBadge status={invoice.status} />
          </div>
          <dl className="space-y-2 text-sm">
            <Row label="Client" value={invoice.client.name} href={`/dashboard/clients/${invoice.client.id}`} />
            <Row label="Project" value={invoice.project ? `${invoice.project.code} · ${invoice.project.name}` : ""} href={invoice.project ? `/dashboard/projects/${invoice.project.id}` : undefined} />
            <Row label="Issued" value={formatDate(invoice.issueDate)} />
            <Row label="Due" value={formatDate(invoice.dueDate)} />
            <Row label="Currency" value={invoice.currency} />
          </dl>
          {invoice.notes ? <p className="mt-4 whitespace-pre-wrap text-sm text-muted">{invoice.notes}</p> : null}
        </section>
        <section className="rounded-xl border border-border bg-white p-5 shadow-sm lg:col-span-2">
          <h2 className="mb-3 font-semibold">Totals</h2>
          <dl className="ml-auto max-w-sm space-y-2 text-sm">
            <Row label="Subtotal" value={formatMoney(invoice.subtotal, invoice.currency)} />
            <Row label="Discount" value={formatMoney(invoice.discount, invoice.currency)} />
            <Row label={`Tax (${money(invoice.taxRate.toString()).toFixed(2)}%)`} value={formatMoney(invoice.taxAmount, invoice.currency)} />
            <Row label="Total" value={formatMoney(invoice.total, invoice.currency)} />
            <Row label="Amount paid" value={formatMoney(invoice.amountPaid, invoice.currency)} />
            <div className="flex justify-between gap-4 border-t border-border pt-2 text-base font-semibold">
              <dt>Balance due</dt>
              <dd>{formatMoney(invoice.balanceDue, invoice.currency)}</dd>
            </div>
          </dl>
        </section>
      </div>
      <div className="mt-4">
        <DataTable columns={["Description", "Qty", "Unit price", "Amount"]}>
          {invoice.items.map((item) => (
            <tr key={item.id}>
              <td className="px-4 py-3">{item.description}</td>
              <td className="px-4 py-3">{money(item.quantity.toString()).toFixed(2)}</td>
              <td className="px-4 py-3">{formatMoney(item.unitPrice, invoice.currency)}</td>
              <td className="px-4 py-3">{formatMoney(item.amount, invoice.currency)}</td>
            </tr>
          ))}
        </DataTable>
      </div>
      <section className="mt-4 rounded-xl border border-border bg-white p-5 shadow-sm">
        <h2 className="mb-3 font-semibold">Payments</h2>
        {invoice.payments.length === 0 ? <p className="text-sm text-muted">No payments linked to this invoice.</p> : null}
        <ul className="divide-y divide-border">
          {invoice.payments.map((payment) => (
            <li key={payment.id} className="flex items-center justify-between gap-4 py-2 text-sm">
              <Link href={`/dashboard/payments/${payment.id}`} className="font-medium text-primary">
                {payment.reference}
              </Link>
              <span className="text-muted">
                {labelize(payment.method)} · {labelize(payment.status)} · {formatMoney(payment.amount, invoice.currency)} · {formatDate(payment.paidAt)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Row({ label, value, href }: { label: string; value?: string | null; href?: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">
        {href && value ? (
          <Link href={href} className="text-primary">
            {value}
          </Link>
        ) : (
          value || "—"
        )}
      </dd>
    </div>
  );
}
