import Link from "next/link";
import { notFound } from "next/navigation";
import { archiveClientAction } from "@/actions/clients";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { PdfPreviewActions } from "@/components/pdf/pdf-preview-actions";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can, canAny } from "@/lib/permissions/access";
import { getClient } from "@/lib/services/clients";
import { prisma } from "@/lib/db";

export default async function ClientDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "clients.read")) return <Forbidden />;
  const { id } = await params;
  const client = await getClient(user, id);
  if (!client) notFound();
  const showProjects = canAny(user, ["projects.read", "projects.read.assigned"]);
  const showTickets = canAny(user, ["tickets.read", "tickets.read.assigned"]);
  const showInvoices = can(user, "invoices.read");
  const showPayments = can(user, "payments.read");
  const showDocuments = can(user, "documents.read");
  const showActivity = can(user, "activity.read");
  const activity = showActivity
    ? await prisma.activityLog.findMany({
        where: { entityType: "Client", entityId: id },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: { id: true, action: true, createdAt: true, user: { select: { name: true } } },
      })
    : [];

  return (
    <div>
      <PageHeader
        title={client.name}
        description={client.companyName || "Client profile"}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Clients", href: "/dashboard/clients" }, { label: client.name }]}
        action={
          <div className="flex flex-wrap items-center gap-3">
            <PdfPreviewActions
              previewUrl={`/api/service-agreement/pdf?clientId=${client.id}`}
              downloadUrl={`/api/service-agreement/pdf?clientId=${client.id}&download=1`}
              label="Agreement"
              modalTitle={`Service Agreement · ${client.companyName || client.name}`}
            />
            {can(user, "clients.update") ? (
              <Link href={`/dashboard/clients/${client.id}/edit`} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Edit
              </Link>
            ) : null}
            {can(user, "clients.delete") ? (
              <ConfirmButton label="Archive" confirm="Archive this client? Related projects and invoices stay in the system." action={archiveClientAction.bind(null, client.id)} />
            ) : null}
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-white p-5 shadow-sm lg:col-span-1">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Information</h2>
            <StatusBadge status={client.status} />
          </div>
          <dl className="space-y-2 text-sm">
            <Row label="Type" value={client.type === "COMPANY" ? "Company" : "Individual"} />
            <Row label="Email" value={client.email} />
            <Row label="Phone" value={client.phone} />
            <Row label="Alt. phone" value={client.altPhone} />
            <Row label="Website" value={client.website} />
            <Row label="Location" value={[client.city, client.country].filter(Boolean).join(", ")} />
            <Row label="Address" value={client.address} />
            <Row label="Manager" value={client.manager?.name} />
            <Row label="Created" value={formatDate(client.createdAt)} />
          </dl>
          {client.notes ? <p className="mt-4 whitespace-pre-wrap text-sm text-muted">{client.notes}</p> : null}
        </section>
        <div className="space-y-4 lg:col-span-2">
          {showProjects ? (
            <Related title="Projects" href="/dashboard/projects/new" empty="No projects" rows={client.projects.map((item) => ({ href: `/dashboard/projects/${item.id}`, title: `${item.code} · ${item.name}`, meta: item.status }))} />
          ) : null}
          {showTickets ? (
            <Related title="Tickets" empty="No tickets" rows={client.tickets.map((item) => ({ href: `/dashboard/tickets/${item.id}`, title: `${item.number} · ${item.subject}`, meta: item.status }))} />
          ) : null}
          {showInvoices ? (
            <Related title="Invoices" empty="No invoices" rows={client.invoices.map((item) => ({ href: `/dashboard/invoices/${item.id}`, title: item.number, meta: `${item.status} · ${formatMoney(item.total, item.currency)}` }))} />
          ) : null}
          {showPayments ? (
            <Related title="Payments" empty="No payments" rows={client.payments.map((item) => ({ href: `/dashboard/payments/${item.id}`, title: item.reference, meta: `${item.status} · ${formatMoney(item.amount)}` }))} />
          ) : null}
          {showDocuments ? (
            <Related title="Documents" empty="No documents" rows={client.documents.map((item) => ({ href: `/dashboard/documents/${item.id}`, title: item.originalName, meta: item.category }))} />
          ) : null}
          {showActivity ? (
            <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
              <h2 className="mb-3 font-semibold">Activity</h2>
              {activity.length === 0 ? <p className="text-sm text-muted">No activity yet.</p> : null}
              <ul className="space-y-2 text-sm">
                {activity.map((item) => (
                  <li key={item.id} className="flex justify-between gap-4">
                    <span>{item.action.replaceAll(".", " ")}{item.user ? ` · ${item.user.name}` : ""}</span>
                    <span className="text-muted">{formatDate(item.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{value || "—"}</dd>
    </div>
  );
}

function Related({ title, rows, empty }: { title: string; href?: string; empty: string; rows: { href: string; title: string; meta: string }[] }) {
  return (
    <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
      <h2 className="mb-3 font-semibold">{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-muted">{empty}</p> : null}
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li key={row.href} className="flex items-center justify-between py-2 text-sm">
            <Link href={row.href} className="font-medium text-primary">
              {row.title}
            </Link>
            <span className="text-muted">{row.meta.replaceAll("_", " ")}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
