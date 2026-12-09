import { notFound } from "next/navigation";
import { archiveDocumentAction } from "@/actions/documents";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { can } from "@/lib/permissions/access";
import { getDocument } from "@/lib/services/documents";

export default async function DocumentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "documents.read")) return <Forbidden />;
  const { id } = await params;
  let doc;
  try {
    doc = await getDocument(user, id);
  } catch {
    notFound();
  }
  if (!doc) notFound();

  return (
    <div>
      <PageHeader
        title={doc.originalName}
        description={doc.category}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Documents", href: "/dashboard/documents" }, { label: doc.originalName }]}
        action={
          can(user, "documents.delete") ? (
            <ConfirmButton label="Archive" confirm="Archive this document?" action={archiveDocumentAction.bind(null, doc.id)} />
          ) : null
        }
      />
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        <dl className="space-y-2 text-sm">
          <Row label="Uploaded" value={formatDate(doc.createdAt)} />
          <Row label="Uploaded by" value={doc.uploadedBy.name} />
          <Row label="Size" value={`${Math.round(doc.size / 1024)} KB`} />
          <Row label="Type" value={doc.mimeType} />
          {doc.client ? <Row label="Client" value={doc.client.name} /> : null}
          {doc.project ? <Row label="Project" value={`${doc.project.code} · ${doc.project.name}`} /> : null}
        </dl>
        <div className="mt-4">
          <a href={`/api/documents/${doc.id}`} className="text-sm font-medium text-primary hover:underline" target="_blank" rel="noreferrer">
            Open file
          </a>
        </div>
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