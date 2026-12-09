import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteCalendarEventAction } from "@/actions/calendar";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/dates";
import { can } from "@/lib/permissions/access";
import { getCalendarEvent } from "@/lib/services/calendar";

export default async function CalendarEventPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "calendar.read")) return <Forbidden />;
  const { id } = await params;
  const event = await getCalendarEvent(user, id);
  if (!event) notFound();

  return (
    <div>
      <PageHeader
        title={event.title}
        description={event.type}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Calendar", href: "/dashboard/calendar" }, { label: event.title }]}
        action={
          <div className="flex items-center gap-4">
            {can(user, "calendar.update") ? (
              <Link href={`/dashboard/calendar/${event.id}/edit`} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Edit
              </Link>
            ) : null}
            {can(user, "calendar.update") ? (
              <ConfirmButton label="Delete" confirm="Delete this event?" action={deleteCalendarEventAction.bind(null, event.id)} />
            ) : null}
          </div>
        }
      />
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm text-sm">
        <dl className="space-y-2">
          <Row label="Starts" value={formatDateTime(event.startAt)} />
          <Row label="Ends" value={formatDateTime(event.endAt)} />
          <Row label="Client" value={event.client?.name} />
          <Row label="Project" value={event.project ? `${event.project.code} · ${event.project.name}` : undefined} />
          <Row label="Owner" value={event.owner?.name} />
          <Row label="Created by" value={event.createdBy.name} />
        </dl>
        {event.description ? <p className="mt-4 whitespace-pre-wrap text-muted">{event.description}</p> : null}
      </section>
    </div>
  );
}

function Row({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd>{value || "—"}</dd>
    </div>
  );
}