"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { saveTicketAction } from "@/actions/tickets";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { TicketInput } from "@/lib/validation/schemas";

const empty: TicketInput = {
  subject: "",
  clientId: "",
  projectId: "",
  description: "",
  priority: "MEDIUM",
  status: "OPEN",
  assigneeId: "",
  dueDate: "",
};

export function TicketForm({
  id,
  initial,
  clients,
  projects,
  users,
}: {
  id?: string;
  initial?: TicketInput;
  clients: { id: string; name: string; companyName: string | null }[];
  projects: { id: string; name: string; code: string; clientId: string }[];
  users: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [values, setValues] = useState<TicketInput>(initial || empty);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();
  const set = (key: keyof TicketInput, value: string) => setValues((current) => ({ ...current, [key]: value }));

  const projectChoices = values.clientId ? projects.filter((project) => project.clientId === values.clientId) : projects;

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await saveTicketAction(id || null, values);
          if (!result.ok) {
            setErrors(result.fieldErrors || {});
            toastFailure(result, "Could not save the ticket.");
            return;
          }
          toast.success(result.message || "Saved");
          router.push(`/dashboard/tickets/${result.id}`);
          router.refresh();
        });
      }}
    >
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-base font-semibold">Ticket details</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <Field label="Subject" required error={errors.subject?.[0]}>
              <Input value={values.subject} onChange={(event) => set("subject", event.target.value)} />
            </Field>
          </div>
          <Field label="Client">
            <Select value={values.clientId} onChange={(event) => set("clientId", event.target.value)}>
              <option value="">No client</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                  {client.companyName ? ` (${client.companyName})` : ""}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Project">
            <Select value={values.projectId} onChange={(event) => set("projectId", event.target.value)}>
              <option value="">No project</option>
              {projectChoices.map((project) => (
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
          <Field label="Due date" error={errors.dueDate?.[0]}>
            <Input type="date" value={values.dueDate} onChange={(event) => set("dueDate", event.target.value)} />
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
              <option value="OPEN">Open</option>
              <option value="IN_PROGRESS">In progress</option>
              <option value="WAITING_FOR_RESPONSE">Waiting for response</option>
              <option value="RESOLVED">Resolved</option>
              <option value="CLOSED">Closed</option>
            </Select>
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Description" required error={errors.description?.[0]}>
            <Textarea value={values.description} onChange={(event) => set("description", event.target.value)} />
          </Field>
        </div>
      </section>
      <div className="flex gap-3">
        <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Saving..." : id ? "Save changes" : "Create ticket"}
        </button>
        <button type="button" onClick={() => router.back()} className="h-10 rounded-lg border border-border bg-white px-4 text-sm">
          Cancel
        </button>
      </div>
    </form>
  );
}