import Link from "next/link";
import { ImportButton } from "@/components/layout/import-button";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { SheetRefreshButton } from "@/components/layout/sheet-refresh-button";
import { LeadsDynamicTable } from "@/components/leads/leads-dynamic-table";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/access";
import { listAllLeads } from "@/lib/services/leads";
import { one } from "@/lib/utils";

export const dynamic = "force-dynamic";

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
  const rawLeads = await listAllLeads(user);

  const leads = rawLeads.map((lead) => ({
    id: lead.id,
    name: lead.name,
    company: lead.company,
    email: lead.email,
    phone: lead.phone,
    source: lead.source,
    status: lead.status,
    estimatedBudgetFormatted: lead.estimatedBudget ? formatMoney(lead.estimatedBudget) : null,
    nextFollowUpFormatted: formatDate(lead.nextFollowUp),
    notes: lead.notes,
  }));

  return (
    <div>
      <PageHeader
        title="Leads"
        description={`All ${leads.length} CRM leads — synced with Google Sheets with instant live search.`}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Leads" }]}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <SheetRefreshButton sheet="leads" label="Refresh from Sheet" />
            {can(user, "leads.create") ? (
              <>
                <ImportButton module="leads" label="Leads" />
                <Link
                  href="/dashboard/leads/new"
                  className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white"
                >
                  Add lead
                </Link>
              </>
            ) : null}
          </div>
        }
      />

      <LeadsDynamicTable
        leads={leads}
        initialQuery={q}
        initialStatus={status}
        canUpdate={can(user, "leads.update")}
        canDelete={can(user, "leads.delete")}
      />
    </div>
  );
}
