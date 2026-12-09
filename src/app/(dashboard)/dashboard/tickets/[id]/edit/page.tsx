import { notFound } from "next/navigation";
import { TicketForm } from "@/components/forms/ticket-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { isoDate } from "@/lib/dates";
import { can, canAny } from "@/lib/permissions/access";
import { activeUsers, clientOptions, projectOptions } from "@/lib/services/options";
import { getTicket } from "@/lib/services/tickets";

export default async function EditTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!canAny(user, ["tickets.read", "tickets.read.assigned"])) return <Forbidden />;
  if (!can(user, "tickets.update")) return <Forbidden />;
  const { id } = await params;
  const ticket = await getTicket(user, id);
  if (!ticket) notFound();
  const [clients, projects, users] = await Promise.all([clientOptions(), projectOptions(user), activeUsers()]);
  return (
    <div>
      <PageHeader
        title="Edit ticket"
        description={ticket.number}
        crumbs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Tickets", href: "/dashboard/tickets" },
          { label: ticket.number, href: `/dashboard/tickets/${ticket.id}` },
          { label: "Edit" },
        ]}
      />
      <TicketForm
        id={ticket.id}
        clients={clients}
        projects={projects}
        users={users}
        initial={{
          subject: ticket.subject,
          clientId: ticket.clientId || "",
          projectId: ticket.projectId || "",
          description: ticket.description,
          priority: ticket.priority,
          status: ticket.status,
          assigneeId: ticket.assigneeId || "",
          dueDate: isoDate(ticket.dueDate),
        }}
      />
    </div>
  );
}