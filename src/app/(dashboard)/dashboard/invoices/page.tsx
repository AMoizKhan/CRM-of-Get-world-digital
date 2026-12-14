import Link from "next/link";
import { deleteInvoiceAction } from "@/actions/invoices";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { DataTable } from "@/components/layout/data-table";
import { ImportButton } from "@/components/layout/import-button";
import { EmptyState, Filters, Forbidden, Pagination } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/access";
import { listInvoices } from "@/lib/services/invoices";
import { one, parsePage } from "@/lib/utils";

const statuses = [
  { value: "DRAFT", label: "Draft" },
  { value: "SENT", label: "Sent" },
  { value: "PARTIALLY_PAID", label: "Partially paid" },
  { value: "PAID", label: "Paid" },
  { value: "OVERDUE", label: "Overdue" },
  { value: "CANCELLED", label: "Cancelled" },
];

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  if (!can(user, "invoices.read")) return <Forbidden />;
  const params = await searchParams;
  const q = one(params.q) || "";
  const status = one(params.status) || "";
  const { page, pageSize, skip } = parsePage(one(params.page));
  const { items, total } = await listInvoices(user, { q, status, skip, pageSize });
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (status) query.set("status", status);

  return (
    <div>
      <PageHeader
        title="Invoices"
        description="Bill clients and track what is still outstanding."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Invoices" }]}
        action={
          can(user, "invoices.create") ? (
            <div className="flex flex-wrap items-center gap-2">
              <ImportButton module="invoices" label="Invoices" />
              <Link href="/dashboard/invoices/new" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                New invoice
              </Link>
            </div>
          ) : null
        }
      />
      <Filters q={q} status={status} statuses={statuses} />
      <div className="mb-3 text-right">
        <a href="/api/invoices/export" className="text-sm font-medium text-primary hover:underline">
          Export CSV
        </a>
      </div>
      {items.length === 0 ? (
        <EmptyState title="No invoices yet" body="Create an invoice when a client is ready to be billed." />
      ) : (
        <DataTable columns={["Number", "Client", "Issued", "Due", "Total", "Balance", "Status", ""]}>
          {items.map((invoice) => (
            <tr key={invoice.id}>
              <td className="px-4 py-3 font-medium">{invoice.number}</td>
              <td className="px-4 py-3">{invoice.client.name}</td>
              <td className="px-4 py-3">{formatDate(invoice.issueDate)}</td>
              <td className="px-4 py-3">{formatDate(invoice.dueDate)}</td>
              <td className="px-4 py-3">{formatMoney(invoice.total, invoice.currency)}</td>
              <td className="px-4 py-3">{formatMoney(invoice.balanceDue, invoice.currency)}</td>
              <td className="px-4 py-3">
                <StatusBadge status={invoice.status} />
              </td>
              <td className="px-4 py-3 text-right whitespace-nowrap">
                <Link href={`/dashboard/invoices/${invoice.id}`} className="mr-3 text-primary">
                  View
                </Link>
                {can(user, "invoices.update") && (invoice.status === "DRAFT" || invoice.status === "SENT") ? (
                  <Link href={`/dashboard/invoices/${invoice.id}/edit`} className="mr-3 text-primary">
                    Edit
                  </Link>
                ) : null}
                {can(user, "invoices.update") ? (
                  <ConfirmButton
                    label="Delete"
                    confirm={`Permanently delete invoice ${invoice.number}? Any linked payments will remain on file unlinked.`}
                    action={deleteInvoiceAction.bind(null, invoice.id)}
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
