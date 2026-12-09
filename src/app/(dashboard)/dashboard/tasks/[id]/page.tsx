import Link from "next/link";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { archiveTaskAction, uploadTaskFileAction } from "@/actions/tasks";
import { EntityUploadForm } from "@/components/forms/entity-upload-form";
import { TaskCommentForm } from "@/components/forms/task-comment-form";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/dates";
import { can, canAny } from "@/lib/permissions/access";
import { canUpdateTask, getTask } from "@/lib/services/tasks";

export default async function TaskDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!canAny(user, ["tasks.read", "tasks.read.assigned"])) return <Forbidden />;
  const { id } = await params;
  const task = await getTask(user, id);
  if (!task) notFound();
  const activity = await prisma.activityLog.findMany({
    where: { entityType: "Task", entityId: id },
    orderBy: { createdAt: "desc" },
    take: 12,
    select: { id: true, action: true, createdAt: true, user: { select: { name: true } } },
  });
  const editable = canUpdateTask(user, task);

  return (
    <div>
      <PageHeader
        title={task.title}
        description={task.project ? `${task.project.code} · ${task.project.name}` : "Standalone task"}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Tasks", href: "/dashboard/tasks" }, { label: task.title }]}
        action={
          <div className="flex items-center gap-4">
            {editable ? (
              <Link href={`/dashboard/tasks/${task.id}/edit`} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Edit
              </Link>
            ) : null}
            {can(user, "tasks.delete") ? (
              <ConfirmButton label="Archive" confirm="Archive this task? Comments and files stay linked in the database." action={archiveTaskAction.bind(null, task.id)} />
            ) : null}
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-white p-5 shadow-sm lg:col-span-1">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-semibold">Information</h2>
            <StatusBadge status={task.status} />
          </div>
          <dl className="space-y-2 text-sm">
            <Row label="Priority" value={<StatusBadge status={task.priority} />} />
            <Row label="Assignee" value={task.assignee?.name} />
            <Row label="Created by" value={task.createdBy.name} />
            <Row label="Deadline" value={formatDate(task.deadline)} />
            <Row label="Created" value={formatDate(task.createdAt)} />
            <Row label="Updated" value={formatDate(task.updatedAt)} />
          </dl>
          {task.description ? <p className="mt-4 whitespace-pre-wrap text-sm text-muted">{task.description}</p> : null}
        </section>
        <div className="space-y-4 lg:col-span-2">
          <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
            <h2 className="mb-4 font-semibold">Comments</h2>
            {task.comments.length === 0 ? <p className="mb-4 text-sm text-muted">No comments yet.</p> : null}
            <ul className="mb-6 space-y-3">
              {task.comments.map((comment) => (
                <li key={comment.id} className="rounded-lg border border-border bg-slate-50/60 px-4 py-3 text-sm">
                  <div className="mb-1 flex justify-between gap-2">
                    <span className="font-medium">{comment.user.name}</span>
                    <span className="text-xs text-muted">{formatDateTime(comment.createdAt)}</span>
                  </div>
                  <p className="whitespace-pre-wrap">{comment.body}</p>
                </li>
              ))}
            </ul>
            <TaskCommentForm taskId={task.id} />
          </section>
          <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
            <h2 className="mb-3 font-semibold">Attachments</h2>
            <EntityUploadForm entityId={task.id} fieldName="taskId" action={uploadTaskFileAction} />
            {task.documents.length === 0 ? <p className="mt-3 text-sm text-muted">No files uploaded.</p> : null}
            <ul className="mt-3 divide-y divide-border text-sm">
              {task.documents.map((doc) => (
                <li key={doc.id} className="flex items-center justify-between py-2">
                  <a href={`/api/documents/${doc.id}`} className="font-medium text-primary hover:underline">
                    {doc.originalName}
                  </a>
                  <span className="text-muted">{formatDate(doc.createdAt)}</span>
                </li>
              ))}
            </ul>
          </section>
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
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value?: ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{value || "—"}</dd>
    </div>
  );
}