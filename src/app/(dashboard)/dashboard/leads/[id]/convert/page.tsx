import { notFound, redirect } from "next/navigation";
import { ConvertLeadForm } from "@/components/forms/convert-lead-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { getLead } from "@/lib/services/leads";

export default async function ConvertLeadPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "leads.convert")) return <Forbidden />;
  const { id } = await params;
  const lead = await getLead(user, id);
  if (!lead) notFound();
  if (lead.convertedClientId) {
    redirect(`/dashboard/clients/${lead.convertedClientId}`);
  }
  return (
    <div>
      <PageHeader
        title="Convert to client"
        description="Create a client from this lead without duplicating an existing conversion."
        crumbs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Leads", href: "/dashboard/leads" },
          { label: lead.name, href: `/dashboard/leads/${lead.id}` },
          { label: "Convert" },
        ]}
      />
      <ConvertLeadForm leadId={lead.id} leadName={lead.name} />
    </div>
  );
}