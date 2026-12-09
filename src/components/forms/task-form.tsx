"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { saveTaskAction } from "@/actions/tasks";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { TaskInput } from "@/lib/validation/schemas";

const empty: TaskInput = {
  title: "",
  description: "",
  projectId: "",
  assigneeId: "",
  deadline: "",
  priority: "MEDIUM",
  status: "TODO",
};

export function TaskForm({
  id,
  initial,
  projects,
  users,
}: {
  id?: string;
  initial?: TaskInput;
  projects: { id: string; name: string; code: string }[];
  users: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [values, setValues] = useState<TaskInput>(initial || empty);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();
  const set = (key: keyof TaskInput, value: string) => setValues((current) => ({ ...current, [key]: value }));

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await saveTaskAction(id || null, values);
          if (!result.ok) {
            setErrors(result.fieldErrors || {});
            toastFailure(result, "Could not save the task.");
            return;
          }
          toast.success(result.message || "Saved");
          router.push(`/dashboard/tasks/${result.id}`);
          router.refresh();
        });
      }}
    >
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-base font-semibold">Task details</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <Field label="Title" required error={errors.title?.[0]}>
              <Input value={values.title} onChange={(event) => set("title", event.target.value)} />
            </Field>
          </div>
          <Field label="Project">
            <Select value={values.projectId} onChange={(event) => set("projectId", event.target.value)}>
              <option value="">No project</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.code} · {project.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Assignee">
            <Select value={values.assigneeId} onChange={(event) => set("assigneeId", event.target.value)}>
              <option value="">Unassigned</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Deadline" error={errors.deadline?.[0]}>
            <Input type="date" value={values.deadline} onChange={(event) => set("deadline", event.target.value)} />
          </Field>
          <Field label="Priority" required>
            <Select value={values.priority} onChange={(event) => set("priority", event.target.value)}>
              <option value="LOW">Low</option>
              <option value="MEDIUM">Medium</option>
              <option value="HIGH">High</option>
              <option value="URGENT">Urgent</option>
            </Select>
          </Field>
          <Field label="Status" required>
            <Select value={values.status} onChange={(event) => set("status", event.target.value)}>
              <option value="TODO">To do</option>
              <option value="IN_PROGRESS">In progress</option>
              <option value="IN_REVIEW">In review</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Description" error={errors.description?.[0]}>
            <Textarea value={values.description} onChange={(event) => set("description", event.target.value)} />
          </Field>
        </div>
      </section>
      <div className="flex gap-3">
        <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Saving..." : id ? "Save changes" : "Create task"}
        </button>
        <button type="button" onClick={() => router.back()} className="h-10 rounded-lg border border-border bg-white px-4 text-sm">
          Cancel
        </button>
      </div>
    </form>
  );
}