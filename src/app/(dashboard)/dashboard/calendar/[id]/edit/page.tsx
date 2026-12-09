import { notFound } from "next/navigation";
import { EventForm } from "@/components/forms/event-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { activeUsers, clientOptions, projectOptions } from "@/lib/services/options";
import { getCalendarEvent } from "@/lib/services/calendar";

function toLocalInput(value: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

export default async function EditCalendarEventPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "calendar.update")) return <Forbidden />;
  const { id } = await params;
  const event = await getCalendarEvent(user, id);
  if (!event) notFound();
  const [clients, projects, owners] = await Promise.all([
    can(user, "clients.read") ? clientOptions() : Promise.resolve([]),
    projectOptions(user),
    activeUsers(),
  ]);

  return (
    <div>
      <PageHeader
        title={`Edit ${event.title}`}
        crumbs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Calendar", href: "/dashboard/calendar" },
          { label: event.title, href: `/dashboard/calendar/${id}` },
          { label: "Edit" },
        ]}
      />
      <EventForm
        id={id}
        clients={clients}
        projects={projects}
        owners={owners}
        initial={{
          title: event.title,
          description: event.description || "",
          startAt: toLocalInput(event.startAt),
          endAt: toLocalInput(event.endAt),
          type: event.type,
          clientId: event.clientId || "",
          projectId: event.projectId || "",
          ownerId: event.ownerId || "",
        }}
      />
    </div>
  );
}