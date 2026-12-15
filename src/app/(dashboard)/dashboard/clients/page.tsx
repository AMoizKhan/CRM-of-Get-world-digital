import Link from "next/link";
import { archiveClientAction } from "@/actions/clients";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { DataTable } from "@/components/layout/data-table";
import { ImportButton } from "@/components/layout/import-button";
import { EmptyState, Filters, Forbidden, Pagination } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { SheetRefreshButton } from "@/components/layout/sheet-refresh-button";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { can } from "@/lib/permissions/access";
import { listClients } from "@/lib/services/clients";
import { one, parsePage } from "@/lib/utils";

const statuses = [
  { value: "ACTIVE", label: "Active" },
  { value: "INACTIVE", label: "Inactive" },
  { value: "PROSPECT", label: "Prospect" },
  { value: "ARCHIVED", label: "Archived" },
];

export const dynamic = "force-dynamic";

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  if (!can(user, "clients.read")) return <Forbidden />;
  const params = await searchParams;
  const q = one(params.q) || "";
  const status = one(params.status) || "";
  const { page, pageSize, skip } = parsePage(one(params.page));
  const { items, total } = await listClients(user, { q, status, skip, pageSize });
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (status) query.set("status", status);

  return (
    <div>
      <PageHeader
        title="Clients"
        description="Companies and people GetWorld Digital works with."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Clients" }]}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <SheetRefreshButton sheet="clients" label="Refresh from Sheet" />
            {can(user, "clients.create") ? (
              <>
                <ImportButton module="clients" label="Clients" />
                <Link href="/dashboard/clients/new" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                  Add client
                </Link>
              </>
            ) : null}
          </div>
        }
      />
      <Filters q={q} status={status} statuses={statuses} />
      <div className="mb-3 text-right">
        <a href="/api/clients/export" className="text-sm font-medium text-primary hover:underline">
          Export CSV
        </a>
      </div>
      {items.length === 0 ? (
        <EmptyState title="No clients yet" body="Add a client to start tracking projects, tickets, and invoices." />
      ) : (
        <DataTable columns={["Name", "Company", "Email", "Phone", "Location", "Status", "Created", ""]}>
          {items.map((client) => (
            <tr key={client.id}>
              <td className="px-4 py-3 font-medium">{client.name}</td>
              <td className="px-4 py-3">{client.companyName || "—"}</td>
              <td className="px-4 py-3">{client.email || "—"}</td>
              <td className="px-4 py-3 whitespace-nowrap">{client.phone || "—"}</td>
              <td className="px-4 py-3">{[client.city, client.country].filter(Boolean).join(", ") || "—"}</td>
              <td className="px-4 py-3">
                <StatusBadge status={client.status} />
              </td>
              <td className="px-4 py-3">{formatDate(client.createdAt)}</td>
              <td className="px-4 py-3 text-right whitespace-nowrap">
                <Link href={`/dashboard/clients/${client.id}`} className="mr-3 text-primary">
                  View
                </Link>
                {can(user, "clients.update") ? (
                  <Link href={`/dashboard/clients/${client.id}/edit`} className="mr-3 text-primary">
                    Edit
                  </Link>
                ) : null}
                {can(user, "clients.delete") ? (
                  <ConfirmButton
                    label="Delete"
                    confirm={`Delete client "${client.name}"? Their history will be archived and removed from active lists.`}
                    action={archiveClientAction.bind(null, client.id)}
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
