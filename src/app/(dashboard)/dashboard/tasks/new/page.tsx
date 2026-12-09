import { TaskForm } from "@/components/forms/task-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { activeUsers, projectOptions } from "@/lib/services/options";

export default async function NewTaskPage() {
  const user = await requireUser();
  if (!can(user, "tasks.create")) return <Forbidden />;
  const [projects, users] = await Promise.all([projectOptions(user), activeUsers()]);
  return (
    <div>
      <PageHeader
        title="Add task"
        description="Create a task and assign it to a team member."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Tasks", href: "/dashboard/tasks" }, { label: "New" }]}
      />
      <TaskForm projects={projects} users={users} />
    </div>
  );
}