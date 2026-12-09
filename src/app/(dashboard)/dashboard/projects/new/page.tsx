import { ProjectForm } from "@/components/forms/project-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { activeUsers, clientOptions } from "@/lib/services/options";

export default async function NewProjectPage() {
  const user = await requireUser();
  if (!can(user, "projects.create")) return <Forbidden />;
  const [clients, users] = await Promise.all([clientOptions(), activeUsers()]);
  return (
    <div>
      <PageHeader
        title="Add project"
        description="Link delivery work to a client and assign your team."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Projects", href: "/dashboard/projects" }, { label: "New" }]}
      />
      <ProjectForm clients={clients} users={users} />
    </div>
  );
}