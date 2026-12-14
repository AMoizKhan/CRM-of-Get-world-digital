import Link from "next/link";
import { notFound } from "next/navigation";
import { deletePaymentAction } from "@/actions/payments";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate, formatDateTime } from "@/lib/dates";
import { labelize } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/access";
import { companySettings } from "@/lib/services/options";
import { getPayment } from "@/lib/services/payments";

const auditLabels: Record<string, string> = {
  clientId: "Client",
  invoiceId: "Invoice",
  projectId: "Project",
  amount: "Amount",
  method: "Method",
  status: "Status",
  paidAt: "Paid date",
  notes: "Notes",
};

function auditEntries(changes: unknown) {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) return [];
  return Object.entries(changes).flatMap(([field, value]) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const from = "from" in value ? value.from : null;
    const to = "to" in value ? value.to : null;
    return [{ field, from: from == null || from === "" ? "—" : String(from), to: to == null || to === "" ? "—" : String(to) }];
  });
}

function showAudit(field: string, value: string) {
  if (value === "—") return value;
  if (field === "status" || field === "method") return labelize(value);
  return value;
}

export default async function PaymentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "payments.read")) return <Forbidden />;
  const { id } = await params;
  const [payment, settings] = await Promise.all([getPayment(user, id), companySettings()]);
  if (!payment) notFound();
  const currency = payment.invoice?.currency || settings.currency;

  return (
    <div>
      <PageHeader
        title={payment.reference}
        description={payment.client.name}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Payments", href: "/dashboard/payments" }, { label: payment.reference }]}
        action={
          can(user, "payments.update") ? (
            <div className="flex items-center gap-4">
              <Link href={`/dashboard/payments/${payment.id}/edit`} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Edit
              </Link>
              <ConfirmButton
                label="Delete"
                confirm={`Delete payment ${payment.reference}? If linked to an invoice, its balance will be recalculated automatically.`}
                action={deletePaymentAction.bind(null, payment.id)}
                redirectTo="/dashboard/payments"
              />
            </div>
          ) : null
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-white p-5 shadow-sm lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Payment</h2>
            <StatusBadge status={payment.status} />
          </div>
          <dl className="space-y-2 text-sm">
            <Row label="Amount" value={formatMoney(payment.amount, currency)} />
            <Row label="Method" value={labelize(payment.method)} />
            <Row label="Paid" value={formatDate(payment.paidAt)} />
            <Row label="Client" value={payment.client.name} href={`/dashboard/clients/${payment.client.id}`} />
            <Row label="Invoice" value={payment.invoice?.number} href={payment.invoice ? `/dashboard/invoices/${payment.invoice.id}` : undefined} />
            <Row label="Project" value={payment.project ? `${payment.project.code} · ${payment.project.name}` : ""} href={payment.project ? `/dashboard/projects/${payment.project.id}` : undefined} />
            <Row label="Recorded by" value={payment.recordedBy.name} />
          </dl>
          {payment.notes ? <p className="mt-4 whitespace-pre-wrap text-sm text-muted">{payment.notes}</p> : null}
        </section>
        {payment.invoice ? (
          <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
            <h2 className="mb-3 font-semibold">Linked invoice</h2>
            <dl className="space-y-2 text-sm">
              <Row label="Number" value={payment.invoice.number} href={`/dashboard/invoices/${payment.invoice.id}`} />
              <Row label="Status" value={labelize(payment.invoice.status)} />
              <Row label="Total" value={formatMoney(payment.invoice.total, payment.invoice.currency)} />
              <Row label="Balance" value={formatMoney(payment.invoice.balanceDue, payment.invoice.currency)} />
            </dl>
          </section>
        ) : null}
      </div>
      <section className="mt-4 rounded-xl border border-border bg-white p-5 shadow-sm">
        <h2 className="mb-3 font-semibold">Audit history</h2>
        {payment.audits.length === 0 ? <p className="text-sm text-muted">No edits yet.</p> : null}
        <ul className="space-y-4">
          {payment.audits.map((audit) => (
            <li key={audit.id} className="text-sm">
              <p className="text-muted">
                {formatDateTime(audit.createdAt)} · {audit.user.name}
              </p>
              <ul className="mt-1 space-y-1">
                {auditEntries(audit.changes).map((change) => (
                  <li key={change.field}>
                    {auditLabels[change.field] || change.field}: {showAudit(change.field, change.from)} to {showAudit(change.field, change.to)}
                  </li>
                ))}
              </ul>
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
