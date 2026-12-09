import { DataTable } from "@/components/layout/data-table";
import { EmptyState, Filters, Forbidden, Pagination } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/dates";
import { can } from "@/lib/permissions/access";
import { listActivityLogs } from "@/lib/services/activity-logs";
import { one, parsePage } from "@/lib/utils";

export default async function ActivityLogsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  if (!can(user, "activity.read")) return <Forbidden />;
  const params = await searchParams;
  const q = one(params.q) || "";
  const action = one(params.action) || "";
  const { page, pageSize, skip } = parsePage(one(params.page));
  const { items, total } = await listActivityLogs(user, { q, action, skip, pageSize });
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (action) query.set("action", action);

  return (
    <div>
      <PageHeader
        title="Activity logs"
        description="Read-only audit trail."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Activity logs" }]}
      />
      <Filters q={q} extra={<input name="action" defaultValue={action} placeholder="Action filter" className="h-10 rounded-lg border border-border px-3 text-sm" />} />
      {items.length === 0 ? (
        <EmptyState title="No activity" body="Actions across the CRM will appear here." />
      ) : (
        <DataTable columns={["When", "User", "Action", "Entity"]}>
          {items.map((item) => (
            <tr key={item.id}>
              <td className="px-4 py-3">{formatDateTime(item.createdAt)}</td>
              <td className="px-4 py-3">{item.user?.name || "System"}</td>
              <td className="px-4 py-3">{item.action}</td>
              <td className="px-4 py-3">
                {item.entityType}
                {item.entityId ? ` · ${item.entityId}` : ""}
              </td>
            </tr>
          ))}
        </DataTable>
      )}
      <Pagination page={page} total={total} pageSize={pageSize} query={query.toString()} />
    </div>
  );
}