import { notFound } from "next/navigation";
import { ProjectForm } from "@/components/forms/project-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { isoDate } from "@/lib/dates";
import { can } from "@/lib/permissions/access";
import { getProject } from "@/lib/services/projects";
import { activeUsers, clientOptions } from "@/lib/services/options";

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "projects.update")) return <Forbidden />;
  const { id } = await params;
  const [project, clients, users] = await Promise.all([getProject(user, id), clientOptions(), activeUsers()]);
  if (!project) notFound();
  return (
    <div>
      <PageHeader
        title="Edit project"
        crumbs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Projects", href: "/dashboard/projects" },
          { label: project.name, href: `/dashboard/projects/${project.id}` },
          { label: "Edit" },
        ]}
      />
      <ProjectForm
        id={project.id}
        currentCode={project.code}
        clients={clients}
        users={users}
        initial={{
          name: project.name,
          code: "",
          clientId: project.clientId,
          description: project.description || "",
          startDate: isoDate(project.startDate),
          deadline: isoDate(project.deadline),
          estimatedBudget: project.estimatedBudget?.toString() || "",
          finalAmount: project.finalAmount?.toString() || "",
          managerId: project.managerId || "",
          memberIds: project.members.map((member) => member.userId),
          priority: project.priority,
          status: project.status,
        }}
      />
    </div>
  );
}