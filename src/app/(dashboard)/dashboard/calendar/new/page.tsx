import { EventForm } from "@/components/forms/event-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { activeUsers, clientOptions, projectOptions } from "@/lib/services/options";

export default async function NewCalendarEventPage() {
  const user = await requireUser();
  if (!can(user, "calendar.create")) return <Forbidden />;
  const [clients, projects, owners] = await Promise.all([
    can(user, "clients.read") ? clientOptions() : Promise.resolve([]),
    projectOptions(user),
    activeUsers(),
  ]);
  return (
    <div>
      <PageHeader
        title="New event"
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Calendar", href: "/dashboard/calendar" }, { label: "New" }]}
      />
      <EventForm clients={clients} projects={projects} owners={owners} />
    </div>
  );
}