"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { saveCalendarEventAction } from "@/actions/calendar";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { EventInput } from "@/lib/validation/schemas";

const empty: EventInput = {
  title: "",
  description: "",
  startAt: "",
  endAt: "",
  type: "MEETING",
  clientId: "",
  projectId: "",
  ownerId: "",
};

export function EventForm({
  id,
  initial,
  clients,
  projects,
  owners,
}: {
  id?: string;
  initial?: EventInput;
  clients: { id: string; name: string }[];
  projects: { id: string; name: string; code: string }[];
  owners: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [values, setValues] = useState<EventInput>(initial || empty);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();
  const set = (key: keyof EventInput, value: string) => setValues((current) => ({ ...current, [key]: value }));

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await saveCalendarEventAction(id || null, values);
          if (!result.ok) {
            setErrors(result.fieldErrors || {});
            toastFailure(result, "Could not save event.");
            return;
          }
          toast.success(result.message || "Saved");
          router.push(id ? `/dashboard/calendar/${id}` : `/dashboard/calendar/${result.id}`);
          router.refresh();
        });
      }}
    >
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Title" required error={errors.title?.[0]}>
            <Input value={values.title} onChange={(event) => set("title", event.target.value)} />
          </Field>
          <Field label="Type" required>
            <Select value={values.type} onChange={(event) => set("type", event.target.value)}>
              <option value="MEETING">Meeting</option>
              <option value="REMINDER">Reminder</option>
              <option value="OTHER">Other</option>
            </Select>
          </Field>
          <Field label="Starts" required error={errors.startAt?.[0]}>
            <Input type="datetime-local" value={values.startAt} onChange={(event) => set("startAt", event.target.value)} />
          </Field>
          <Field label="Ends" required error={errors.endAt?.[0]}>
            <Input type="datetime-local" value={values.endAt} onChange={(event) => set("endAt", event.target.value)} />
          </Field>
          <Field label="Client">
            <Select value={values.clientId} onChange={(event) => set("clientId", event.target.value)}>
              <option value="">None</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Project">
            <Select value={values.projectId} onChange={(event) => set("projectId", event.target.value)}>
              <option value="">None</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.code} · {project.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Owner">
            <Select value={values.ownerId} onChange={(event) => set("ownerId", event.target.value)}>
              <option value="">Unassigned</option>
              {owners.map((owner) => (
                <option key={owner.id} value={owner.id}>
                  {owner.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Description">
            <Textarea value={values.description} onChange={(event) => set("description", event.target.value)} />
          </Field>
        </div>
      </section>
      <div className="flex gap-3">
        <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Saving..." : id ? "Save changes" : "Create event"}
        </button>
        <button type="button" onClick={() => router.back()} className="h-10 rounded-lg border border-border bg-white px-4 text-sm">
          Cancel
        </button>
      </div>
    </form>
  );
}