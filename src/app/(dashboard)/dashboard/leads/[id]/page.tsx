import Link from "next/link";
import { notFound } from "next/navigation";
import { archiveLeadAction } from "@/actions/leads";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/access";
import { getLead } from "@/lib/services/leads";
import { prisma } from "@/lib/db";

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "leads.read")) return <Forbidden />;
  const { id } = await params;
  const lead = await getLead(user, id);
  if (!lead) notFound();
  const converted = Boolean(lead.convertedClientId);
  const activity = await prisma.activityLog.findMany({
    where: { entityType: "Lead", entityId: id },
    orderBy: { createdAt: "desc" },
    take: 12,
    select: { id: true, action: true, createdAt: true, user: { select: { name: true } } },
  });

  return (
    <div>
      <PageHeader
        title={lead.name}
        description={lead.company || "Lead profile"}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Leads", href: "/dashboard/leads" }, { label: lead.name }]}
        action={
          <div className="flex items-center gap-4">
            {can(user, "leads.convert") && !converted ? (
              <Link href={`/dashboard/leads/${lead.id}/convert`} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Convert to client
              </Link>
            ) : null}
            {can(user, "leads.update") ? (
              <Link href={`/dashboard/leads/${lead.id}/edit`} className="inline-flex h-10 items-center rounded-lg border border-border bg-white px-4 text-sm font-medium">
                Edit
              </Link>
            ) : null}
            {can(user, "leads.delete") ? (
              <ConfirmButton label="Archive" confirm="Archive this lead? You can still find it in exports if needed." action={archiveLeadAction.bind(null, lead.id)} />
            ) : null}
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-white p-5 shadow-sm lg:col-span-1">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Information</h2>
            <StatusBadge status={lead.status} />
          </div>
          <dl className="space-y-2 text-sm">
            <Row label="Company" value={lead.company} />
            <Row label="Email" value={lead.email} />
            <Row label="Phone" value={lead.phone} />
            <Row label="Source" value={lead.source.replaceAll("_", " ")} />
            <Row label="Interested in" value={lead.interestedService} />
            <Row label="Estimated budget" value={lead.estimatedBudget ? formatMoney(lead.estimatedBudget) : null} />
            <Row label="Assigned to" value={lead.assignedUser?.name} />
            <Row label="Next follow-up" value={formatDate(lead.nextFollowUp)} />
            <Row label="Created" value={formatDate(lead.createdAt)} />
            {converted ? (
              <Row
                label="Client"
                value={
                  lead.convertedClient ? (
                    <Link href={`/dashboard/clients/${lead.convertedClient.id}`} className="text-primary hover:underline">
                      {lead.convertedClient.name}
                    </Link>
                  ) : (
                    "Converted"
                  )
                }
              />
            ) : null}
          </dl>
          {lead.notes ? <p className="mt-4 whitespace-pre-wrap text-sm text-muted">{lead.notes}</p> : null}
        </section>
        <section className="rounded-xl border border-border bg-white p-5 shadow-sm lg:col-span-2">
          <h2 className="mb-3 font-semibold">Activity</h2>
          {activity.length === 0 ? <p className="text-sm text-muted">No activity yet.</p> : null}
          <ul className="space-y-2 text-sm">
            {activity.map((item) => (
              <li key={item.id} className="flex justify-between gap-4">
                <span>
                  {item.action.replaceAll(".", " ")}
                  {item.user ? ` · ${item.user.name}` : ""}
                </span>
                <span className="text-muted">{formatDate(item.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{value ?? "—"}</dd>
    </div>
  );
}