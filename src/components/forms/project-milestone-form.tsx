"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { addMilestoneAction } from "@/actions/projects";
import { Field, Input, Textarea } from "@/components/ui/field";

export function ProjectMilestoneForm({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();

  return (
    <form
      className="rounded-xl border border-dashed border-border bg-slate-50 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await addMilestoneAction({ projectId, title, description, dueDate });
          if (!result.ok) {
            setErrors(result.fieldErrors || {});
            toastFailure(result, "Could not add milestone.");
            return;
          }
          toast.success(result.message || "Milestone added.");
          setTitle("");
          setDescription("");
          setDueDate("");
          setErrors({});
          router.refresh();
        });
      }}
    >
      <h3 className="mb-3 text-sm font-semibold">Add milestone</h3>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Title" required error={errors.title?.[0]}>
          <Input value={title} onChange={(event) => setTitle(event.target.value)} />
        </Field>
        <Field label="Due date" error={errors.dueDate?.[0]}>
          <Input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
        </Field>
      </div>
      <div className="mt-3">
        <Field label="Description" error={errors.description?.[0]}>
          <Textarea value={description} onChange={(event) => setDescription(event.target.value)} className="min-h-20" />
        </Field>
      </div>
      <button disabled={pending} className="mt-3 h-9 rounded-lg bg-primary px-3 text-sm font-medium text-white disabled:opacity-60">
        {pending ? "Adding..." : "Add milestone"}
      </button>
    </form>
  );
}