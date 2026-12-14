import Link from "next/link";
import { archiveProjectAction } from "@/actions/projects";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { DataTable } from "@/components/layout/data-table";
import { ImportButton } from "@/components/layout/import-button";
import { EmptyState, Filters, Forbidden, Pagination } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can, seesAssignedProjects } from "@/lib/permissions/access";
import { listProjects } from "@/lib/services/projects";
import { one, parsePage } from "@/lib/utils";

const statuses = [
  { value: "PLANNING", label: "Planning" },
  { value: "NOT_STARTED", label: "Not started" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "ON_HOLD", label: "On hold" },
  { value: "REVIEW", label: "Review" },
  { value: "COMPLETED", label: "Completed" },
  { value: "CANCELLED", label: "Cancelled" },
];

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  if (!seesAssignedProjects(user)) return <Forbidden />;
  const params = await searchParams;
  const q = one(params.q) || "";
  const status = one(params.status) || "";
  const { page, pageSize, skip } = parsePage(one(params.page));
  const { items, total } = await listProjects(user, { q, status, skip, pageSize });
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (status) query.set("status", status);

  return (
    <div>
      <PageHeader
        title="Projects"
        description="Delivery work tied to clients, tasks, and milestones."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Projects" }]}
        action={
          can(user, "projects.create") ? (
            <div className="flex flex-wrap items-center gap-2">
              <ImportButton module="projects" label="Projects" />
              <Link href="/dashboard/projects/new" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Add project
              </Link>
            </div>
          ) : null
        }
      />
      <Filters q={q} status={status} statuses={statuses} />
      {items.length === 0 ? (
        <EmptyState title="No projects yet" body="Create a project to track delivery, team, and billing." />
      ) : (
        <DataTable columns={["Code", "Name", "Client", "Manager", "Deadline", "Budget", "Status", ""]}>
          {items.map((project) => (
            <tr key={project.id}>
              <td className="px-4 py-3 font-medium">{project.code}</td>
              <td className="px-4 py-3">{project.name}</td>
              <td className="px-4 py-3">{project.client.name}</td>
              <td className="px-4 py-3">{project.manager?.name || "—"}</td>
              <td className="px-4 py-3">{formatDate(project.deadline)}</td>
              <td className="px-4 py-3">{project.estimatedBudget ? formatMoney(project.estimatedBudget) : "—"}</td>
              <td className="px-4 py-3">
                <StatusBadge status={project.status} />
              </td>
              <td className="px-4 py-3 text-right whitespace-nowrap">
                <Link href={`/dashboard/projects/${project.id}`} className="mr-3 text-primary">
                  View
                </Link>
                {can(user, "projects.update") ? (
                  <Link href={`/dashboard/projects/${project.id}/edit`} className="mr-3 text-primary">
                    Edit
                  </Link>
                ) : null}
                {can(user, "projects.delete") ? (
                  <ConfirmButton
                    label="Delete"
                    confirm={`Delete project "${project.name}"? It will be archived and removed from active projects.`}
                    action={archiveProjectAction.bind(null, project.id)}
                  />
                ) : null}
              </td>
            </tr>
          ))}
        </DataTable>
      )}
      <Pagination page={page} total={total} pageSize={pageSize} query={query.toString()} />
    </div>
  );
}