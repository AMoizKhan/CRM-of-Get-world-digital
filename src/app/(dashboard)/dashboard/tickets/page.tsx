import Link from "next/link";
import { archiveTicketAction } from "@/actions/tickets";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { DataTable } from "@/components/layout/data-table";
import { ImportButton } from "@/components/layout/import-button";
import { EmptyState, Filters, Forbidden, Pagination } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { can, canAny } from "@/lib/permissions/access";
import { listTickets } from "@/lib/services/tickets";
import { one, parsePage } from "@/lib/utils";

const statuses = [
  { value: "OPEN", label: "Open" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "WAITING_FOR_RESPONSE", label: "Waiting for response" },
  { value: "RESOLVED", label: "Resolved" },
  { value: "CLOSED", label: "Closed" },
];

export default async function TicketsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  if (!canAny(user, ["tickets.read", "tickets.read.assigned"])) return <Forbidden />;
  const params = await searchParams;
  const q = one(params.q) || "";
  const status = one(params.status) || "";
  const { page, pageSize, skip } = parsePage(one(params.page));
  const { items, total } = await listTickets(user, { q, status, skip, pageSize });
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (status) query.set("status", status);

  return (
    <div>
      <PageHeader
        title="Tickets"
        description="Support requests linked to clients and projects."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Tickets" }]}
        action={
          can(user, "tickets.create") ? (
            <div className="flex flex-wrap items-center gap-2">
              <ImportButton module="tickets" label="Tickets" />
              <Link href="/dashboard/tickets/new" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Add ticket
              </Link>
            </div>
          ) : null
        }
      />
      <Filters q={q} status={status} statuses={statuses} />
      {items.length === 0 ? (
        <EmptyState title="No tickets yet" body="Open a ticket to track client issues and requests." />
      ) : (
        <DataTable columns={["Ticket", "Subject", "Client", "Assignee", "Priority", "Status", "Due", ""]}>
          {items.map((ticket) => (
            <tr key={ticket.id}>
              <td className="px-4 py-3 font-medium">{ticket.number}</td>
              <td className="px-4 py-3">{ticket.subject}</td>
              <td className="px-4 py-3">{ticket.client?.name || "—"}</td>
              <td className="px-4 py-3">{ticket.assignee?.name || "—"}</td>
              <td className="px-4 py-3">
                <StatusBadge status={ticket.priority} />
              </td>
              <td className="px-4 py-3">
                <StatusBadge status={ticket.status} />
              </td>
              <td className="px-4 py-3">{formatDate(ticket.dueDate)}</td>
              <td className="px-4 py-3 text-right whitespace-nowrap">
                <Link href={`/dashboard/tickets/${ticket.id}`} className="mr-3 text-primary">
                  View
                </Link>
                {can(user, "tickets.update") ? (
                  <Link href={`/dashboard/tickets/${ticket.id}/edit`} className="mr-3 text-primary">
                    Edit
                  </Link>
                ) : null}
                {can(user, "tickets.delete") ? (
                  <ConfirmButton
                    label="Delete"
                    confirm={`Delete ticket ${ticket.number} ("${ticket.subject}")?`}
                    action={archiveTicketAction.bind(null, ticket.id)}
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