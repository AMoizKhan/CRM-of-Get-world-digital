import { notFound } from "next/navigation";
import { LeadForm } from "@/components/forms/lead-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { isoDate } from "@/lib/dates";
import { can } from "@/lib/permissions/access";
import { getLead } from "@/lib/services/leads";
import { activeUsers } from "@/lib/services/options";

export default async function EditLeadPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "leads.update")) return <Forbidden />;
  const { id } = await params;
  const [lead, assignees] = await Promise.all([getLead(user, id), activeUsers()]);
  if (!lead) notFound();
  return (
    <div>
      <PageHeader
        title="Edit lead"
        crumbs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Leads", href: "/dashboard/leads" },
          { label: lead.name, href: `/dashboard/leads/${lead.id}` },
          { label: "Edit" },
        ]}
      />
      <LeadForm
        id={lead.id}
        assignees={assignees}
        initial={{
          name: lead.name,
          company: lead.company || "",
          email: lead.email || "",
          phone: lead.phone || "",
          source: lead.source,
          estimatedBudget: lead.estimatedBudget?.toString() || "",
          interestedService: lead.interestedService || "",
          assignedUserId: lead.assignedUserId || "",
          nextFollowUp: isoDate(lead.nextFollowUp),
          notes: lead.notes || "",
          status: lead.status,
        }}
      />
    </div>
  );
}