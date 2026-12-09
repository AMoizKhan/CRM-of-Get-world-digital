import { TicketForm } from "@/components/forms/ticket-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { activeUsers, clientOptions, projectOptions } from "@/lib/services/options";

export default async function NewTicketPage() {
  const user = await requireUser();
  if (!can(user, "tickets.create")) return <Forbidden />;
  const [clients, projects, users] = await Promise.all([clientOptions(), projectOptions(user), activeUsers()]);
  return (
    <div>
      <PageHeader
        title="Add ticket"
        description="Log a support request for a client or project."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Tickets", href: "/dashboard/tickets" }, { label: "New" }]}
      />
      <TicketForm clients={clients} projects={projects} users={users} />
    </div>
  );
}