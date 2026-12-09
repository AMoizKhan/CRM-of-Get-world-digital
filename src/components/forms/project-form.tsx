"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { saveProjectAction } from "@/actions/projects";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { ProjectInput } from "@/lib/validation/schemas";

const empty: ProjectInput = {
  name: "",
  code: "",
  clientId: "",
  description: "",
  startDate: "",
  deadline: "",
  estimatedBudget: "",
  finalAmount: "",
  managerId: "",
  memberIds: [],
  priority: "MEDIUM",
  status: "PLANNING",
};

export function ProjectForm({
  id,
  initial,
  clients,
  users,
  currentCode,
}: {
  id?: string;
  initial?: ProjectInput;
  clients: { id: string; name: string; companyName: string | null }[];
  users: { id: string; name: string }[];
  currentCode?: string;
}) {
  const router = useRouter();
  const [values, setValues] = useState<ProjectInput>(initial || empty);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();
  const set = (key: keyof ProjectInput, value: string) => setValues((current) => ({ ...current, [key]: value }));

  const toggleMember = (userId: string) => {
    setValues((current) => {
      const has = current.memberIds.includes(userId);
      return {
        ...current,
        memberIds: has ? current.memberIds.filter((id) => id !== userId) : [...current.memberIds, userId],
      };
    });
  };

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await saveProjectAction(id || null, values);
          if (!result.ok) {
            setErrors(result.fieldErrors || {});
            toastFailure(result, "Could not save the project.");
            return;
          }
          toast.success(result.message || "Saved");
          router.push(`/dashboard/projects/${result.id}`);
          router.refresh();
        });
      }}
    >
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-base font-semibold">Project details</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Project name" required error={errors.name?.[0]}>
            <Input value={values.name} onChange={(event) => set("name", event.target.value)} />
          </Field>
          <Field label="Project code" error={errors.code?.[0]}>
            <Input
              value={values.code}
              onChange={(event) => set("code", event.target.value)}
              placeholder={id ? currentCode || "GW-0001" : "Leave blank to auto-generate"}
            />
          </Field>
          <Field label="Client" required error={errors.clientId?.[0]}>
            <Select value={values.clientId} onChange={(event) => set("clientId", event.target.value)}>
              <option value="">Select client</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.companyName ? `${client.name} (${client.companyName})` : client.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Project manager">
            <Select value={values.managerId} onChange={(event) => set("managerId", event.target.value)}>
              <option value="">Unassigned</option>
              {users.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Start date" error={errors.startDate?.[0]}>
            <Input type="date" value={values.startDate} onChange={(event) => set("startDate", event.target.value)} />
          </Field>
          <Field label="Deadline" error={errors.deadline?.[0]}>
            <Input type="date" value={values.deadline} onChange={(event) => set("deadline", event.target.value)} />
          </Field>
          <Field label="Estimated budget" error={errors.estimatedBudget?.[0]}>
            <Input value={values.estimatedBudget} onChange={(event) => set("estimatedBudget", event.target.value)} placeholder="0.00" />
          </Field>
          <Field label="Final amount" error={errors.finalAmount?.[0]}>
            <Input value={values.finalAmount} onChange={(event) => set("finalAmount", event.target.value)} placeholder="0.00" />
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
              <option value="PLANNING">Planning</option>
              <option value="NOT_STARTED">Not started</option>
              <option value="IN_PROGRESS">In progress</option>
              <option value="ON_HOLD">On hold</option>
              <option value="REVIEW">Review</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Description">
            <Textarea value={values.description} onChange={(event) => set("description", event.target.value)} />
          </Field>
        </div>
        <div className="mt-4">
          <p className="mb-2 text-sm font-medium">Team members</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {users.map((person) => (
              <label key={person.id} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                <input type="checkbox" checked={values.memberIds.includes(person.id)} onChange={() => toggleMember(person.id)} />
                {person.name}
              </label>
            ))}
          </div>
        </div>
      </section>
      <div className="flex gap-3">
        <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Saving..." : id ? "Save changes" : "Create project"}
        </button>
        <button type="button" onClick={() => router.back()} className="h-10 rounded-lg border border-border bg-white px-4 text-sm">
          Cancel
        </button>
      </div>
    </form>
  );
}