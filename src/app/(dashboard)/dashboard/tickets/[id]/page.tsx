import Link from "next/link";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { archiveTicketAction, uploadTicketFileAction } from "@/actions/tickets";
import { EntityUploadForm } from "@/components/forms/entity-upload-form";
import { TicketCommentForm } from "@/components/forms/ticket-comment-form";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/dates";
import { labelize } from "@/lib/format";
import { can, canAny } from "@/lib/permissions/access";
import { activeUsers } from "@/lib/services/options";
import { getTicket } from "@/lib/services/tickets";

export default async function TicketDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!canAny(user, ["tickets.read", "tickets.read.assigned"])) return <Forbidden />;
  const { id } = await params;
  const ticket = await getTicket(user, id);
  if (!ticket) notFound();
  const [activity, team] = await Promise.all([
    prisma.activityLog.findMany({
      where: { entityType: "Ticket", entityId: id },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: { id: true, action: true, createdAt: true, user: { select: { name: true } } },
    }),
    activeUsers(),
  ]);
  const names = new Map<string, string>(team.map((member) => [member.id, member.name]));
  const publicComments = ticket.comments.filter((comment) => !comment.isInternal);
  const internalComments = ticket.comments.filter((comment) => comment.isInternal);
  const showInternal = can(user, "tickets.internal");

  return (
    <div>
      <PageHeader
        title={`${ticket.number} · ${ticket.subject}`}
        description={ticket.client?.name || "Support ticket"}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Tickets", href: "/dashboard/tickets" }, { label: ticket.number }]}
        action={
          <div className="flex items-center gap-4">
            {can(user, "tickets.update") ? (
              <Link href={`/dashboard/tickets/${ticket.id}/edit`} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Edit
              </Link>
            ) : null}
            {can(user, "tickets.delete") ? (
              <ConfirmButton label="Archive" confirm="Archive this ticket? History and files remain stored." action={archiveTicketAction.bind(null, ticket.id)} />
            ) : null}
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-white p-5 shadow-sm lg:col-span-1">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-semibold">Information</h2>
            <StatusBadge status={ticket.status} />
          </div>
          <dl className="space-y-2 text-sm">
            <Row label="Priority" value={<StatusBadge status={ticket.priority} />} />
            <Row label="Client" value={ticket.client?.name} />
            <Row
              label="Project"
              value={ticket.project ? (
                <Link href={`/dashboard/projects/${ticket.project.id}`} className="text-primary hover:underline">
                  {ticket.project.code}
                </Link>
              ) : undefined}
            />
            <Row label="Assignee" value={ticket.assignee?.name} />
            <Row label="Created by" value={ticket.createdBy.name} />
            <Row label="Due date" value={formatDate(ticket.dueDate)} />
            <Row label="Created" value={formatDate(ticket.createdAt)} />
          </dl>
          <p className="mt-4 whitespace-pre-wrap text-sm text-muted">{ticket.description}</p>
        </section>
        <div className="space-y-4 lg:col-span-2">
          <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
            <h2 className="mb-4 font-semibold">Public conversation</h2>
            {publicComments.length === 0 ? <p className="mb-4 text-sm text-muted">No replies yet.</p> : null}
            <ul className="mb-6 space-y-3">
              {publicComments.map((comment) => (
                <li key={comment.id} className="rounded-lg border border-border bg-slate-50/60 px-4 py-3 text-sm">
                  <div className="mb-1 flex justify-between gap-2">
                    <span className="font-medium">{comment.user.name}</span>
                    <span className="text-xs text-muted">{formatDateTime(comment.createdAt)}</span>
                  </div>
                  <p className="whitespace-pre-wrap">{comment.body}</p>
                </li>
              ))}
            </ul>
            <TicketCommentForm ticketId={ticket.id} />
          </section>
          {showInternal ? (
            <section className="rounded-xl border border-amber-200 bg-amber-50/40 p-5 shadow-sm">
              <h2 className="mb-4 font-semibold">Internal notes</h2>
              {internalComments.length === 0 ? <p className="mb-4 text-sm text-muted">No internal notes yet.</p> : null}
              <ul className="mb-6 space-y-3">
                {internalComments.map((comment) => (
                  <li key={comment.id} className="rounded-lg border border-amber-200 bg-white px-4 py-3 text-sm">
                    <div className="mb-1 flex justify-between gap-2">
                      <span className="font-medium">{comment.user.name}</span>
                      <span className="text-xs text-muted">{formatDateTime(comment.createdAt)}</span>
                    </div>
                    <p className="whitespace-pre-wrap">{comment.body}</p>
                  </li>
                ))}
              </ul>
              <TicketCommentForm ticketId={ticket.id} internal />
            </section>
          ) : null}
          <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
            <h2 className="mb-3 font-semibold">Attachments</h2>
            <EntityUploadForm entityId={ticket.id} fieldName="ticketId" action={uploadTicketFileAction} />
            {ticket.documents.length === 0 ? <p className="mt-3 text-sm text-muted">No files uploaded.</p> : null}
            <ul className="mt-3 divide-y divide-border text-sm">
              {ticket.documents.map((doc) => (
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
            <h2 className="mb-3 font-semibold">Assignment & status history</h2>
            {ticket.events.length === 0 ? <p className="text-sm text-muted">No changes recorded yet.</p> : null}
            <ul className="space-y-2 text-sm">
              {ticket.events.map((event) => (
                <li key={event.id} className="flex justify-between gap-4 border-b border-border pb-2 last:border-0">
                  <span>
                    {labelize(event.field)} changed from {formatEventValue(event.field, event.oldValue, names)} to {formatEventValue(event.field, event.newValue, names)}
                    {event.user ? ` · ${event.user.name}` : ""}
                  </span>
                  <span className="shrink-0 text-muted">{formatDateTime(event.createdAt)}</span>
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

function formatEventValue(field: string, value: string | null, names: Map<string, string>) {
  if (!value) return "—";
  if (field === "assigneeId") return names.get(value) || value;
  return labelize(value);
}

function Row({ label, value }: { label: string; value?: ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{value || "—"}</dd>
    </div>
  );
}