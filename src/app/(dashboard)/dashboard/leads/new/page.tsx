import { LeadForm } from "@/components/forms/lead-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { activeUsers } from "@/lib/services/options";

export default async function NewLeadPage() {
  const user = await requireUser();
  if (!can(user, "leads.create")) return <Forbidden />;
  const assignees = await activeUsers();
  return (
    <div>
      <PageHeader
        title="Add lead"
        description="Capture a new prospect and schedule follow-ups."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Leads", href: "/dashboard/leads" }, { label: "New" }]}
      />
      <LeadForm assignees={assignees} />
    </div>
  );
}