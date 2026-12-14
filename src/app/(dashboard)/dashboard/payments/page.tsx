import Link from "next/link";
import { deletePaymentAction } from "@/actions/payments";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { DataTable } from "@/components/layout/data-table";
import { ImportButton } from "@/components/layout/import-button";
import { EmptyState, Filters, Forbidden, Pagination } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { labelize } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/access";
import { companySettings } from "@/lib/services/options";
import { listPayments } from "@/lib/services/payments";
import { one, parsePage } from "@/lib/utils";

const statuses = [
  { value: "PENDING", label: "Pending" },
  { value: "COMPLETED", label: "Completed" },
  { value: "FAILED", label: "Failed" },
  { value: "REFUNDED", label: "Refunded" },
];

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  if (!can(user, "payments.read")) return <Forbidden />;
  const params = await searchParams;
  const q = one(params.q) || "";
  const status = one(params.status) || "";
  const { page, pageSize, skip } = parsePage(one(params.page));
  const [{ items, total }, settings] = await Promise.all([listPayments(user, { q, status, skip, pageSize }), companySettings()]);
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (status) query.set("status", status);

  return (
    <div>
      <PageHeader
        title="Payments"
        description="Money received from clients. Payments are kept for the audit trail."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Payments" }]}
        action={
          can(user, "payments.create") ? (
            <div className="flex flex-wrap items-center gap-2">
              <ImportButton module="payments" label="Payments" />
              <Link href="/dashboard/payments/new" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Record payment
              </Link>
            </div>
          ) : null
        }
      />
      <Filters q={q} status={status} statuses={statuses} />
      <div className="mb-3 text-right">
        <a href="/api/payments/export" className="text-sm font-medium text-primary hover:underline">
          Export CSV
        </a>
      </div>
      {items.length === 0 ? (
        <EmptyState title="No payments yet" body="Record a payment when a client pays an invoice." />
      ) : (
        <DataTable columns={["Reference", "Client", "Invoice", "Amount", "Method", "Status", "Paid", ""]}>
          {items.map((payment) => (
            <tr key={payment.id}>
              <td className="px-4 py-3 font-medium">{payment.reference}</td>
              <td className="px-4 py-3">{payment.client.name}</td>
              <td className="px-4 py-3">{payment.invoice?.number || "—"}</td>
              <td className="px-4 py-3">{formatMoney(payment.amount, payment.invoice?.currency || settings.currency)}</td>
              <td className="px-4 py-3">{labelize(payment.method)}</td>
              <td className="px-4 py-3">
                <StatusBadge status={payment.status} />
              </td>
              <td className="px-4 py-3">{formatDate(payment.paidAt)}</td>
              <td className="px-4 py-3 text-right whitespace-nowrap">
                <Link href={`/dashboard/payments/${payment.id}`} className="mr-3 text-primary">
                  View
                </Link>
                {can(user, "payments.update") ? (
                  <Link href={`/dashboard/payments/${payment.id}/edit`} className="mr-3 text-primary">
                    Edit
                  </Link>
                ) : null}
                {can(user, "payments.update") ? (
                  <ConfirmButton
                    label="Delete"
                    confirm={`Delete payment ${payment.reference}? If linked to an invoice, the invoice balance will be recalculated automatically.`}
                    action={deletePaymentAction.bind(null, payment.id)}
                  />
                ) : null}
              </td>
            </tr>
          ))}
        </DataTable>
      )}
      <Pagination page={page} total={total} pageSize={pageSize} query={query.toString()} />
    </div>
  );
}
