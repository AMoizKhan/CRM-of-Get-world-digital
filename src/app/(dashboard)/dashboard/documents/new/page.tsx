import { DocumentUploadForm } from "@/components/forms/document-upload-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { clientOptions, projectOptions } from "@/lib/services/options";

export default async function NewDocumentPage() {
  const user = await requireUser();
  if (!can(user, "documents.create")) return <Forbidden />;
  const [clients, projects] = await Promise.all([
    can(user, "clients.read") ? clientOptions() : Promise.resolve([]),
    projectOptions(user),
  ]);
  return (
    <div>
      <PageHeader
        title="Upload document"
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Documents", href: "/dashboard/documents" }, { label: "New" }]}
      />
      <DocumentUploadForm clients={clients} projects={projects} />
    </div>
  );
}