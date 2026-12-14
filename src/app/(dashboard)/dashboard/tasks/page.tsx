import Link from "next/link";
import type { ReactNode } from "react";
import { archiveTaskAction } from "@/actions/tasks";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { DataTable } from "@/components/layout/data-table";
import { ImportButton } from "@/components/layout/import-button";
import { EmptyState, Filters, Forbidden, Pagination } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { can, canAny } from "@/lib/permissions/access";
import { listTasks } from "@/lib/services/tasks";
import { cn, one, parsePage } from "@/lib/utils";

const statuses = [
  { value: "TODO", label: "To do" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "IN_REVIEW", label: "In review" },
  { value: "COMPLETED", label: "Completed" },
  { value: "CANCELLED", label: "Cancelled" },
];

const kanbanColumns = [
  { status: "TODO", label: "To Do" },
  { status: "IN_PROGRESS", label: "In Progress" },
  { status: "IN_REVIEW", label: "In Review" },
  { status: "COMPLETED", label: "Completed" },
] as const;

function scopeHref(base: Record<string, string>, scope?: string, view?: string) {
  const params = new URLSearchParams(base);
  if (scope) params.set("scope", scope);
  else params.delete("scope");
  if (view) params.set("view", view);
  else params.delete("view");
  const text = params.toString();
  return text ? `?${text}` : "?";
}

export default async function TasksPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  if (!canAny(user, ["tasks.read", "tasks.read.assigned"])) return <Forbidden />;
  const params = await searchParams;
  const q = one(params.q) || "";
  const status = one(params.status) || "";
  const scope = one(params.scope) || "all";
  const view = one(params.view) || "";
  const isKanban = view === "kanban";
  const { page, pageSize, skip } = parsePage(one(params.page), isKanban ? 200 : 10);
  const { items, total } = await listTasks(user, {
    q,
    status,
    scope: scope === "all" ? undefined : scope,
    skip: isKanban ? 0 : skip,
    pageSize: isKanban ? 200 : pageSize,
  });

  const baseQuery: Record<string, string> = {};
  if (q) baseQuery.q = q;
  if (status) baseQuery.status = status;

  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (status) query.set("status", status);
  if (scope && scope !== "all") query.set("scope", scope);
  if (isKanban) query.set("view", "kanban");

  return (
    <div>
      <PageHeader
        title="Tasks"
        description="Track work across projects and assignees."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Tasks" }]}
        action={
          can(user, "tasks.create") ? (
            <div className="flex flex-wrap items-center gap-2">
              <ImportButton module="tasks" label="Tasks" />
              <Link href="/dashboard/tasks/new" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Add task
              </Link>
            </div>
          ) : null
        }
      />
      <nav className="mb-4 flex flex-wrap gap-2 text-sm">
        <ScopeLink href={scopeHref(baseQuery, undefined)} active={scope === "all" && !isKanban}>
          All
        </ScopeLink>
        <ScopeLink href={scopeHref(baseQuery, "mine")} active={scope === "mine" && !isKanban}>
          My tasks
        </ScopeLink>
        <ScopeLink href={scopeHref(baseQuery, "overdue")} active={scope === "overdue" && !isKanban}>
          Overdue
        </ScopeLink>
        <ScopeLink href={scopeHref(baseQuery, scope === "all" ? undefined : scope, "kanban")} active={isKanban}>
          Kanban
        </ScopeLink>
      </nav>
      <Filters q={q} status={status} statuses={statuses} />
      {items.length === 0 ? (
        <EmptyState title="No tasks yet" body="Create a task or adjust filters to see results." />
      ) : isKanban ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {kanbanColumns.map((column) => {
            const columnItems = items.filter((task) => task.status === column.status);
            return (
              <section key={column.status} className="flex min-h-64 flex-col rounded-xl border border-border bg-slate-50/80 p-3">
                <header className="mb-3 flex items-center justify-between">
                  <h2 className="text-sm font-semibold">{column.label}</h2>
                  <span className="text-xs text-muted">{columnItems.length}</span>
                </header>
                <ul className="flex flex-1 flex-col gap-2">
                  {columnItems.map((task) => (
                    <li key={task.id}>
                      <Link
                        href={`/dashboard/tasks/${task.id}`}
                        className="block rounded-lg border border-border bg-white p-3 shadow-sm transition hover:border-primary/40"
                      >
                        <p className="font-medium text-sm">{task.title}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <StatusBadge status={task.priority} />
                          {task.deadline ? <span className="text-xs text-muted">Due {formatDate(task.deadline)}</span> : null}
                        </div>
                        {task.assignee ? <p className="mt-1 text-xs text-muted">{task.assignee.name}</p> : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      ) : (
        <DataTable columns={["Task", "Project", "Assignee", "Priority", "Status", "Deadline", ""]}>
          {items.map((task) => (
            <tr key={task.id}>
              <td className="px-4 py-3 font-medium">{task.title}</td>
              <td className="px-4 py-3">{task.project ? `${task.project.code}` : "—"}</td>
              <td className="px-4 py-3">{task.assignee?.name || "—"}</td>
              <td className="px-4 py-3">
                <StatusBadge status={task.priority} />
              </td>
              <td className="px-4 py-3">
                <StatusBadge status={task.status} />
              </td>
              <td className="px-4 py-3">{formatDate(task.deadline)}</td>
              <td className="px-4 py-3 text-right whitespace-nowrap">
                <Link href={`/dashboard/tasks/${task.id}`} className="mr-3 text-primary">
                  View
                </Link>
                {can(user, "tasks.update") ? (
                  <Link href={`/dashboard/tasks/${task.id}/edit`} className="mr-3 text-primary">
                    Edit
                  </Link>
                ) : null}
                {can(user, "tasks.delete") ? (
                  <ConfirmButton
                    label="Delete"
                    confirm={`Delete task "${task.title}"?`}
                    action={archiveTaskAction.bind(null, task.id)}
                  />
                ) : null}
              </td>
            </tr>
          ))}
        </DataTable>
      )}
      {!isKanban ? <Pagination page={page} total={total} pageSize={pageSize} query={query.toString()} /> : null}
    </div>
  );
}

function ScopeLink({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={`/dashboard/tasks${href}`}
      className={cn(
        "rounded-full px-3 py-1.5 font-medium",
        active ? "bg-primary text-white" : "border border-border bg-white text-muted hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}
