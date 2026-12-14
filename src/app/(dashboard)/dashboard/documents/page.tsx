import Link from "next/link";
import { archiveDocumentAction } from "@/actions/documents";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { DataTable } from "@/components/layout/data-table";
import { EmptyState, Filters, Forbidden, Pagination } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { can } from "@/lib/permissions/access";
import { listDocuments } from "@/lib/services/documents";
import { one, parsePage } from "@/lib/utils";

const categories = [
  { value: "CONTRACT", label: "Contract" },
  { value: "PROPOSAL", label: "Proposal" },
  { value: "INVOICE", label: "Invoice" },
  { value: "RECEIPT", label: "Receipt" },
  { value: "BRIEF", label: "Brief" },
  { value: "IDENTITY", label: "Identity" },
  { value: "OTHER", label: "Other" },
];

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  if (!can(user, "documents.read")) return <Forbidden />;
  const params = await searchParams;
  const q = one(params.q) || "";
  const category = one(params.status) || "";
  const { page, pageSize, skip } = parsePage(one(params.page));
  const { items, total } = await listDocuments(user, { q, category, skip, pageSize });
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (category) query.set("status", category);

  return (
    <div>
      <PageHeader
        title="Documents"
        description="Contracts, briefs, and uploaded files."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Documents" }]}
        action={
          can(user, "documents.create") ? (
            <Link href="/dashboard/documents/new" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
              Upload
            </Link>
          ) : null
        }
      />
      <Filters q={q} status={category} statuses={categories} />
      {items.length === 0 ? (
        <EmptyState title="No documents" body="Upload a file and link it to a client or project." />
      ) : (
        <DataTable columns={["Name", "Category", "Linked to", "Uploaded", ""]}>
          {items.map((doc) => (
            <tr key={doc.id}>
              <td className="px-4 py-3 font-medium">{doc.originalName}</td>
              <td className="px-4 py-3">{doc.category}</td>
              <td className="px-4 py-3">
                {doc.client?.name || doc.project?.name || doc.task?.title || doc.ticket?.number || "—"}
              </td>
              <td className="px-4 py-3">{formatDate(doc.createdAt)}</td>
              <td className="px-4 py-3 text-right whitespace-nowrap">
                <Link href={`/dashboard/documents/${doc.id}`} className="mr-3 text-primary">
                  View
                </Link>
                {can(user, "documents.delete") ? (
                  <ConfirmButton
                    label="Delete"
                    confirm={`Delete document "${doc.originalName}"?`}
                    action={archiveDocumentAction.bind(null, doc.id)}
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