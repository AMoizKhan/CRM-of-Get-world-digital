import Link from "next/link";
import { deleteNotificationAction } from "@/actions/notifications";
import { MarkAllNotificationsReadButton, MarkNotificationReadButton } from "@/components/forms/notification-actions";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { EmptyState, Forbidden, Pagination } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/dates";
import { can } from "@/lib/permissions/access";
import { listMyNotifications } from "@/lib/services/notifications-list";
import { one, parsePage } from "@/lib/utils";

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  if (!can(user, "notifications.read")) return <Forbidden />;
  const params = await searchParams;
  const unreadOnly = one(params.unread) === "1";
  const { page, pageSize, skip } = parsePage(one(params.page));
  const { items, total, unread } = await listMyNotifications(user, { skip, pageSize, unreadOnly });
  const query = unreadOnly ? "unread=1" : "";

  return (
    <div>
      <PageHeader
        title="Notifications"
        description={unread ? `${unread} unread` : "Your updates"}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Notifications" }]}
        action={<MarkAllNotificationsReadButton />}
      />
      <div className="mb-4 flex gap-2 text-sm">
        <Link href="/dashboard/notifications" className={!unreadOnly ? "font-medium text-primary" : "text-muted"}>
          All
        </Link>
        <Link href="/dashboard/notifications?unread=1" className={unreadOnly ? "font-medium text-primary" : "text-muted"}>
          Unread
        </Link>
      </div>
      {items.length === 0 ? (
        <EmptyState title="No notifications" body="You are all caught up." />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-white shadow-sm">
          {items.map((item) => (
            <li key={item.id} className={`px-4 py-3 text-sm ${item.readAt ? "opacity-80" : "bg-primary-soft/70"}`}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-medium">{item.title}</p>
                  <p className="text-muted">{item.body}</p>
                  <p className="mt-1 text-xs text-muted">{formatDateTime(item.createdAt)}</p>
                  {item.link ? (
                    <Link href={item.link} className="mt-1 inline-block text-primary hover:underline">
                      Open
                    </Link>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {!item.readAt ? <MarkNotificationReadButton id={item.id} /> : null}
                  <ConfirmButton
                    label="Delete"
                    confirm="Delete this notification?"
                    action={deleteNotificationAction.bind(null, item.id)}
                  />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={page} total={total} pageSize={pageSize} query={query} />
    </div>
  );
}