import Link from "next/link";
import { notFound } from "next/navigation";
import { archiveProjectAction } from "@/actions/projects";
import { MilestoneToggleButton } from "@/components/forms/milestone-toggle-button";
import { ProjectCommentForm } from "@/components/forms/project-comment-form";
import { ProjectMilestoneForm } from "@/components/forms/project-milestone-form";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { PdfPreviewActions } from "@/components/pdf/pdf-preview-actions";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can, seesAssignedProjects } from "@/lib/permissions/access";
import { getProject } from "@/lib/services/projects";
import { cn, one } from "@/lib/utils";

const tabs = [
  { key: "overview", label: "Overview" },
  { key: "tasks", label: "Tasks" },
  { key: "milestones", label: "Milestones" },
  { key: "team", label: "Team" },
  { key: "tickets", label: "Tickets" },
  { key: "payments", label: "Payments", permission: "payments.read" as const },
  { key: "invoices", label: "Invoices", permission: "invoices.read" as const },
  { key: "documents", label: "Documents" },
  { key: "activity", label: "Activity" },
];

export default async function ProjectDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  if (!seesAssignedProjects(user)) return <Forbidden />;
  const { id } = await params;
  const sp = await searchParams;
  const tab = one(sp.tab) || "overview";
  const project = await getProject(user, id);
  if (!project) notFound();

  const completedTasks = project.tasks.filter((task) => task.status === "COMPLETED").length;
  const totalTasks = project.tasks.length;
  const progress = totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0;
  const showPayments = can(user, "payments.read");
  const showInvoices = can(user, "invoices.read");
  const visibleTabs = tabs.filter((item) => {
    if (item.permission === "payments.read") return showPayments;
    if (item.permission === "invoices.read") return showInvoices;
    return true;
  });
  const activeTab = visibleTabs.some((item) => item.key === tab) ? tab : "overview";

  const activity =
    activeTab === "activity"
      ? await prisma.activityLog.findMany({
          where: { entityType: "Project", entityId: id },
          orderBy: { createdAt: "desc" },
          take: 40,
          select: { id: true, action: true, createdAt: true, user: { select: { name: true } } },
        })
      : [];

  const tabHref = (key: string) => `/dashboard/projects/${id}?tab=${key}`;

  return (
    <div>
      <PageHeader
        title={`${project.code} · ${project.name}`}
        description={project.client.companyName ? `${project.client.name} · ${project.client.companyName}` : project.client.name}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Projects", href: "/dashboard/projects" }, { label: project.name }]}
        action={
          <div className="flex flex-wrap items-center gap-3">
            <PdfPreviewActions
              previewUrl={`/api/service-agreement/pdf?projectId=${project.id}`}
              downloadUrl={`/api/service-agreement/pdf?projectId=${project.id}&download=1`}
              label="Agreement"
              modalTitle={`Service Agreement · ${project.name}`}
            />
            {can(user, "projects.update") ? (
              <Link href={`/dashboard/projects/${project.id}/edit`} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Edit
              </Link>
            ) : null}
            {can(user, "projects.delete") && !project.archivedAt ? (
              <ConfirmButton label="Archive" confirm="Archive this project? Historical invoices and tickets remain." action={archiveProjectAction.bind(null, project.id)} />
            ) : null}
          </div>
        }
      />

      <section className="mb-6 grid gap-4 rounded-xl border border-border bg-white p-5 shadow-sm lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={project.status} />
            <StatusBadge status={project.priority} />
            {project.archivedAt ? <span className="text-xs text-muted">Archived {formatDate(project.archivedAt)}</span> : null}
          </div>
          <p className="text-sm text-muted">Task progress</p>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress}%` }} />
          </div>
          <p className="mt-1 text-xs text-muted">
            {completedTasks} of {totalTasks} tasks completed ({progress}%)
          </p>
        </div>
        <dl className="space-y-2 text-sm">
          <Row label="Deadline" value={formatDate(project.deadline)} />
          <Row label="Estimated budget" value={project.estimatedBudget ? formatMoney(project.estimatedBudget) : "—"} />
          <Row label="Final amount" value={project.finalAmount ? formatMoney(project.finalAmount) : "—"} />
          <Row label="Manager" value={project.manager?.name || "—"} />
        </dl>
      </section>

      <nav className="mb-4 flex flex-wrap gap-2 border-b border-border pb-2">
        {visibleTabs.map((item) => (
          <Link
            key={item.key}
            href={tabHref(item.key)}
            className={cn(
              "rounded-lg px-3 py-2 text-sm font-medium",
              activeTab === item.key ? "bg-primary/10 text-primary" : "text-muted hover:bg-slate-50 hover:text-foreground",
            )}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      {activeTab === "overview" ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <section className="rounded-xl border border-border bg-white p-5 shadow-sm lg:col-span-2">
            <h2 className="mb-3 font-semibold">Summary</h2>
            {project.description ? <p className="whitespace-pre-wrap text-sm text-muted">{project.description}</p> : <p className="text-sm text-muted">No description.</p>}
            <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
              <Row label="Start date" value={formatDate(project.startDate)} />
              <Row label="Client" value={<Link href={`/dashboard/clients/${project.client.id}`} className="text-primary hover:underline">{project.client.name}</Link>} />
            </dl>
            <div className="mt-6">
              <h3 className="mb-3 font-semibold">Comments</h3>
              <ProjectCommentForm projectId={project.id} />
              <ul className="mt-4 space-y-3">
                {project.comments.map((comment) => (
                  <li key={comment.id} className="rounded-lg border border-border px-3 py-2 text-sm">
                    <p className="whitespace-pre-wrap">{comment.body}</p>
                    <p className="mt-1 text-xs text-muted">
                      {comment.user.name} · {formatDateTime(comment.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </section>
          <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
            <h2 className="mb-3 font-semibold">Recent milestones</h2>
            {project.milestones.length === 0 ? <p className="text-sm text-muted">No milestones yet.</p> : null}
            <ul className="space-y-2 text-sm">
              {project.milestones.slice(0, 5).map((milestone) => (
                <li key={milestone.id} className="flex items-center justify-between gap-2">
                  <span className={milestone.completedAt ? "text-muted line-through" : ""}>{milestone.title}</span>
                  <span className="text-xs text-muted">{formatDate(milestone.dueDate)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : null}

      {activeTab === "tasks" ? (
        <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
          <h2 className="mb-3 font-semibold">Tasks</h2>
          {project.tasks.length === 0 ? <p className="text-sm text-muted">No tasks on this project.</p> : null}
          <ul className="divide-y divide-border">
            {project.tasks.map((task) => (
              <li key={task.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                <div>
                  <Link href={`/dashboard/tasks/${task.id}`} className="font-medium text-primary">
                    {task.title}
                  </Link>
                  <p className="text-xs text-muted">{task.assignee?.name || "Unassigned"}</p>
                </div>
                <div className="text-right">
                  <StatusBadge status={task.status} />
                  <p className="mt-1 text-xs text-muted">{formatDate(task.deadline)}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {activeTab === "milestones" ? (
        <div className="space-y-4">
          {can(user, "projects.update") ? <ProjectMilestoneForm projectId={project.id} /> : null}
          <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
            <h2 className="mb-3 font-semibold">Milestones</h2>
            {project.milestones.length === 0 ? <p className="text-sm text-muted">No milestones yet.</p> : null}
            <ul className="divide-y divide-border">
              {project.milestones.map((milestone) => (
                <li key={milestone.id} className="py-3 text-sm">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className={cn("font-medium", milestone.completedAt && "text-muted line-through")}>{milestone.title}</p>
                      {milestone.description ? <p className="mt-1 text-muted">{milestone.description}</p> : null}
                      <p className="mt-1 text-xs text-muted">Due {formatDate(milestone.dueDate)}</p>
                    </div>
                    {can(user, "projects.update") ? (
                      <MilestoneToggleButton projectId={project.id} milestoneId={milestone.id} completed={Boolean(milestone.completedAt)} />
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : null}

      {activeTab === "team" ? (
        <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
          <h2 className="mb-3 font-semibold">Team</h2>
          <div className="mb-4 rounded-lg border border-border bg-slate-50 p-3 text-sm">
            <p className="font-medium">Project manager</p>
            <p className="text-muted">{project.manager?.name || "Unassigned"}</p>
          </div>
          <ul className="divide-y divide-border">
            {project.members.map((member) => (
              <li key={member.userId} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <p className="font-medium">{member.user.name}</p>
                  <p className="text-xs text-muted">{member.user.email}</p>
                </div>
                <span className="text-muted">{member.projectRole}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {activeTab === "tickets" ? (
        <ListSection
          title="Tickets"
          empty="No tickets linked to this project."
          rows={project.tickets.map((ticket) => ({
            href: `/dashboard/tickets/${ticket.id}`,
            title: `${ticket.number} · ${ticket.subject}`,
            meta: `${ticket.status.replaceAll("_", " ")} · ${formatDate(ticket.dueDate)}`,
          }))}
        />
      ) : null}

      {activeTab === "payments" && showPayments ? (
        <ListSection
          title="Payments"
          empty="No payments recorded for this project."
          rows={project.payments.map((payment) => ({
            href: `/dashboard/payments/${payment.id}`,
            title: payment.reference,
            meta: `${payment.status} · ${formatMoney(payment.amount)}`,
          }))}
        />
      ) : null}

      {activeTab === "invoices" && showInvoices ? (
        <ListSection
          title="Invoices"
          empty="No invoices for this project."
          rows={project.invoices.map((invoice) => ({
            href: `/dashboard/invoices/${invoice.id}`,
            title: invoice.number,
            meta: `${invoice.status} · ${formatMoney(invoice.total, invoice.currency)}`,
          }))}
        />
      ) : null}

      {activeTab === "documents" ? (
        <ListSection
          title="Documents"
          empty="No documents uploaded."
          rows={project.documents.map((doc) => ({
            href: `/dashboard/documents/${doc.id}`,
            title: doc.originalName,
            meta: `${doc.category} · ${formatDate(doc.createdAt)}`,
          }))}
        />
      ) : null}

      {activeTab === "activity" ? (
        <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
          <h2 className="mb-3 font-semibold">Activity</h2>
          {activity.length === 0 ? <p className="text-sm text-muted">No activity yet.</p> : null}
          <ul className="space-y-2 text-sm">
            {activity.map((item) => (
              <li key={item.id} className="flex justify-between gap-4">
                <span>
                  {item.action.replaceAll(".", " ")}
                  {item.user ? ` · ${item.user.name}` : ""}
                </span>
                <span className="text-muted">{formatDate(item.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}

function ListSection({ title, empty, rows }: { title: string; empty: string; rows: { href: string; title: string; meta: string }[] }) {
  return (
    <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
      <h2 className="mb-3 font-semibold">{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-muted">{empty}</p> : null}
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li key={row.href} className="flex items-center justify-between py-3 text-sm">
            <Link href={row.href} className="font-medium text-primary">
              {row.title}
            </Link>
            <span className="text-muted">{row.meta}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}