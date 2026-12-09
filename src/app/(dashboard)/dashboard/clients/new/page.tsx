import { ClientForm } from "@/components/forms/client-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { activeUsers } from "@/lib/services/options";

export default async function NewClientPage() {
  const user = await requireUser();
  if (!can(user, "clients.create")) return <Forbidden />;
  const managers = await activeUsers();
  return (
    <div>
      <PageHeader
        title="Add client"
        description="Create a client record. Financial history is never permanently deleted."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Clients", href: "/dashboard/clients" }, { label: "New" }]}
      />
      <ClientForm managers={managers} />
    </div>
  );
}
