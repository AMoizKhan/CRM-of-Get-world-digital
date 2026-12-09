"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { saveLeadAction } from "@/actions/leads";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { LeadInput } from "@/lib/validation/schemas";

const empty: LeadInput = {
  name: "",
  company: "",
  email: "",
  phone: "",
  source: "OTHER",
  estimatedBudget: "",
  interestedService: "",
  assignedUserId: "",
  nextFollowUp: "",
  notes: "",
  status: "NEW",
};

export function LeadForm({
  id,
  initial,
  assignees,
}: {
  id?: string;
  initial?: LeadInput;
  assignees: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [values, setValues] = useState<LeadInput>(initial || empty);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();
  const set = (key: keyof LeadInput, value: string) => setValues((current) => ({ ...current, [key]: value }));

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await saveLeadAction(id || null, values);
          if (!result.ok) {
            setErrors(result.fieldErrors || {});
            toastFailure(result, "Could not save the lead.");
            return;
          }
          toast.success(result.message || "Saved");
          router.push(`/dashboard/leads/${result.id}`);
          router.refresh();
        });
      }}
    >
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-base font-semibold">Lead information</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Contact name" required error={errors.name?.[0]}>
            <Input value={values.name} onChange={(event) => set("name", event.target.value)} />
          </Field>
          <Field label="Company" error={errors.company?.[0]}>
            <Input value={values.company} onChange={(event) => set("company", event.target.value)} />
          </Field>
          <Field label="Email" error={errors.email?.[0]}>
            <Input type="email" value={values.email} onChange={(event) => set("email", event.target.value)} />
          </Field>
          <Field label="Phone" error={errors.phone?.[0]}>
            <Input value={values.phone} onChange={(event) => set("phone", event.target.value)} />
          </Field>
          <Field label="Source" required>
            <Select value={values.source} onChange={(event) => set("source", event.target.value)}>
              <option value="WEBSITE">Website</option>
              <option value="REFERRAL">Referral</option>
              <option value="SOCIAL">Social</option>
              <option value="EMAIL">Email</option>
              <option value="PHONE">Phone</option>
              <option value="ADVERTISEMENT">Advertisement</option>
              <option value="OTHER">Other</option>
            </Select>
          </Field>
          <Field label="Status" required>
            <Select value={values.status} onChange={(event) => set("status", event.target.value)}>
              <option value="NEW">New</option>
              <option value="CONTACTED">Contacted</option>
              <option value="QUALIFIED">Qualified</option>
              <option value="PROPOSAL_SENT">Proposal sent</option>
              <option value="NEGOTIATION">Negotiation</option>
              <option value="WON">Won</option>
              <option value="LOST">Lost</option>
            </Select>
          </Field>
          <Field label="Estimated budget" error={errors.estimatedBudget?.[0]}>
            <Input value={values.estimatedBudget} onChange={(event) => set("estimatedBudget", event.target.value)} placeholder="0.00" />
          </Field>
          <Field label="Interested service" error={errors.interestedService?.[0]}>
            <Input value={values.interestedService} onChange={(event) => set("interestedService", event.target.value)} />
          </Field>
          <Field label="Assigned to">
            <Select value={values.assignedUserId} onChange={(event) => set("assignedUserId", event.target.value)}>
              <option value="">Unassigned</option>
              {assignees.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Next follow-up" error={errors.nextFollowUp?.[0]}>
            <Input type="date" value={values.nextFollowUp} onChange={(event) => set("nextFollowUp", event.target.value)} />
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Notes">
            <Textarea value={values.notes} onChange={(event) => set("notes", event.target.value)} />
          </Field>
        </div>
      </section>
      <div className="flex gap-3">
        <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Saving..." : id ? "Save changes" : "Create lead"}
        </button>
        <button type="button" onClick={() => router.back()} className="h-10 rounded-lg border border-border bg-white px-4 text-sm">
          Cancel
        </button>
      </div>
    </form>
  );
}