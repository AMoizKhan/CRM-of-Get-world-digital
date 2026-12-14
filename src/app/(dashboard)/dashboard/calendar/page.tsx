import Link from "next/link";
import { deleteCalendarEventAction } from "@/actions/calendar";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { ImportButton } from "@/components/layout/import-button";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { todayIso } from "@/lib/dates";
import { can } from "@/lib/permissions/access";
import { listCalendarItems } from "@/lib/services/calendar";
import { one } from "@/lib/utils";
import { formatDateTime } from "@/lib/dates";

const views = [
  { value: "month", label: "Month" },
  { value: "week", label: "Week" },
  { value: "day", label: "Day" },
];

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  if (!can(user, "calendar.read")) return <Forbidden />;
  const params = await searchParams;
  const view = one(params.view) || "month";
  const date = one(params.date) || todayIso();
  const items = await listCalendarItems(user, view, date);

  const queryBase = (nextView: string, nextDate: string) => `?view=${nextView}&date=${nextDate}`;

  return (
    <div>
      <PageHeader
        title="Calendar"
        description="Meetings, reminders, and deadlines."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Calendar" }]}
        action={
          can(user, "calendar.create") ? (
            <div className="flex flex-wrap items-center gap-2">
              <ImportButton module="calendar" label="Calendar Events" />
              <Link href="/dashboard/calendar/new" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                New event
              </Link>
            </div>
          ) : null
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {views.map((item) => (
          <Link
            key={item.value}
            href={`/dashboard/calendar${queryBase(item.value, date)}`}
            className={`rounded-lg border px-3 py-2 text-sm ${view === item.value ? "border-primary bg-primary/5 text-primary" : "border-border bg-white"}`}
          >
            {item.label}
          </Link>
        ))}
        <input
          type="date"
          name="date"
          defaultValue={date}
          className="h-10 rounded-lg border border-border px-3 text-sm"
          form="calendar-date-jump"
        />
        <form id="calendar-date-jump" action="/dashboard/calendar" method="get" className="inline">
          <input type="hidden" name="view" value={view} />
          <button className="h-10 rounded-lg border border-border bg-white px-3 text-sm">Go</button>
        </form>
      </div>

      {view === "month" ? <MonthGrid date={date} items={items} /> : <AgendaList items={items} canDelete={can(user, "calendar.update")} />}
    </div>
  );
}

function MonthGrid({
  date,
  items,
}: {
  date: string;
  items: Awaited<ReturnType<typeof listCalendarItems>>;
}) {
  const [year, month] = date.split("-").map(Number);
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const mondayOffset = firstWeekday === 0 ? 6 : firstWeekday - 1;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: { iso: string; day: number }[] = [];
  for (let i = 0; i < mondayOffset; i++) cells.push({ iso: "", day: 0 });
  for (let day = 1; day <= daysInMonth; day++) {
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    cells.push({ iso, day });
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-white shadow-sm">
      <div className="grid grid-cols-7 border-b border-border bg-slate-50 text-center text-xs font-medium text-muted">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label) => (
          <div key={label} className="px-2 py-2">
            {label}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {cells.map((cell, index) => {
          const dayItems = cell.iso
            ? items.filter((item) => item.startAt.toISOString().slice(0, 10) === cell.iso).slice(0, 3)
            : [];
          return (
            <div key={`${cell.iso}-${index}`} className="min-h-28 border-b border-r border-border p-2 text-xs">
              {cell.day ? <span className="font-medium text-foreground">{cell.day}</span> : null}
              <ul className="mt-1 space-y-1">
                {dayItems.map((item) => (
                  <li key={item.id}>
                    {item.href ? (
                      <Link href={item.href} className={`block truncate rounded px-1 py-0.5 ${item.editable ? "bg-primary-soft text-primary" : "bg-slate-100 text-slate-700"}`}>
                        {item.title}
                      </Link>
                    ) : (
                      <span className="block truncate text-muted">{item.title}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AgendaList({
  items,
  canDelete,
}: {
  items: Awaited<ReturnType<typeof listCalendarItems>>;
  canDelete: boolean;
}) {
  if (!items.length) return <p className="text-sm text-muted">Nothing scheduled in this range.</p>;
  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-white shadow-sm">
      {items.map((item) => (
        <li key={item.id} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
          <div>
            <div className="font-medium">{item.title}</div>
            <div className="text-muted">{formatDateTime(item.startAt)}</div>
          </div>
          <div className="flex items-center gap-3">
            {item.href ? (
              <Link href={item.href} className="text-primary">
                {item.editable ? "Open" : "View"}
              </Link>
            ) : null}
            {canDelete && item.editable ? (
              <ConfirmButton
                label="Delete"
                confirm={`Delete calendar event "${item.title}"?`}
                action={deleteCalendarEventAction.bind(null, item.id)}
              />
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}