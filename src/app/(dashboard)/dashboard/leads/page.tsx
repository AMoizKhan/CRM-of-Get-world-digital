import Link from "next/link";
import { archiveLeadAction } from "@/actions/leads";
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
import { listLeads } from "@/lib/services/leads";
import { one, parsePage } from "@/lib/utils";

const statuses = [
  { value: "NEW", label: "New" },
  { value: "CONTACTED", label: "Contacted" },
  { value: "QUALIFIED", label: "Qualified" },
  { value: "PROPOSAL_SENT", label: "Proposal sent" },
  { value: "NEGOTIATION", label: "Negotiation" },
  { value: "WON", label: "Won" },
  { value: "LOST", label: "Lost" },
];

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  if (!can(user, "leads.read")) return <Forbidden />;
  const params = await searchParams;
  const q = one(params.q) || "";
  const status = one(params.status) || "";
  const { page, pageSize, skip } = parsePage(one(params.page));
  const { items, total } = await listLeads(user, { q, status, skip, pageSize });
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (status) query.set("status", status);

  return (
    <div>
      <PageHeader
        title="Leads"
        description="Prospects before they become clients."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Leads" }]}
        action={
          can(user, "leads.create") ? (
            <div className="flex flex-wrap items-center gap-2">
              <ImportButton module="leads" label="Leads" />
              <Link href="/dashboard/leads/new" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Add lead
              </Link>
            </div>
          ) : null
        }
      />
      <Filters q={q} status={status} statuses={statuses} />
      {items.length === 0 ? (
        <EmptyState title="No leads yet" body="Add a lead to track outreach and follow-ups." />
      ) : (
        <DataTable columns={["Name", "Company", "Email", "Phone", "Source", "Budget", "Follow-up", "Status", ""]}>
          {items.map((lead) => (
            <tr key={lead.id}>
              <td className="px-4 py-3 font-medium">{lead.name}</td>
              <td className="px-4 py-3">{lead.company || "—"}</td>
              <td className="px-4 py-3">{lead.email || "—"}</td>
              <td className="px-4 py-3 whitespace-nowrap">{lead.phone || "—"}</td>
              <td className="px-4 py-3">{lead.source.replaceAll("_", " ")}</td>
              <td className="px-4 py-3">{lead.estimatedBudget ? formatMoney(lead.estimatedBudget) : "—"}</td>
              <td className="px-4 py-3">{formatDate(lead.nextFollowUp)}</td>
              <td className="px-4 py-3">
                <StatusBadge status={lead.status} />
              </td>
              <td className="px-4 py-3 text-right whitespace-nowrap">
                <Link href={`/dashboard/leads/${lead.id}`} className="mr-3 text-primary">
                  View
                </Link>
                {can(user, "leads.update") ? (
                  <Link href={`/dashboard/leads/${lead.id}/edit`} className="mr-3 text-primary">
                    Edit
                  </Link>
                ) : null}
                {can(user, "leads.delete") ? (
                  <ConfirmButton
                    label="Delete"
                    confirm={`Delete lead "${lead.name}"? This removes the lead from active lists and Google Sheets.`}
                    action={archiveLeadAction.bind(null, lead.id)}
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