import { notFound } from "next/navigation";
import { TaskForm } from "@/components/forms/task-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { isoDate } from "@/lib/dates";
import { can, canAny } from "@/lib/permissions/access";
import { activeUsers, projectOptions } from "@/lib/services/options";
import { canUpdateTask, getTask } from "@/lib/services/tasks";

export default async function EditTaskPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!canAny(user, ["tasks.read", "tasks.read.assigned"])) return <Forbidden />;
  const { id } = await params;
  const task = await getTask(user, id);
  if (!task) notFound();
  if (!canUpdateTask(user, task)) return <Forbidden />;
  const [projects, users] = await Promise.all([projectOptions(user), activeUsers()]);
  return (
    <div>
      <PageHeader
        title="Edit task"
        description={task.title}
        crumbs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Tasks", href: "/dashboard/tasks" },
          { label: task.title, href: `/dashboard/tasks/${task.id}` },
          { label: "Edit" },
        ]}
      />
      <TaskForm
        id={task.id}
        projects={projects}
        users={users}
        initial={{
          title: task.title,
          description: task.description || "",
          projectId: task.projectId || "",
          assigneeId: task.assigneeId || "",
          deadline: isoDate(task.deadline),
          priority: task.priority,
          status: task.status,
        }}
      />
    </div>
  );
}