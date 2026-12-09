"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { saveClientAction } from "@/actions/clients";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { ClientInput } from "@/lib/validation/schemas";

const empty: ClientInput = {
  name: "",
  companyName: "",
  email: "",
  phone: "",
  altPhone: "",
  website: "",
  country: "",
  city: "",
  address: "",
  type: "COMPANY",
  status: "ACTIVE",
  managerId: "",
  notes: "",
};

export function ClientForm({
  id,
  initial,
  managers,
}: {
  id?: string;
  initial?: ClientInput;
  managers: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [values, setValues] = useState<ClientInput>(initial || empty);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();
  const set = (key: keyof ClientInput, value: string) => setValues((current) => ({ ...current, [key]: value }));

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await saveClientAction(id || null, values);
          if (!result.ok) {
            setErrors(result.fieldErrors || {});
            toastFailure(result, "Could not save the client.");
            return;
          }
          toast.success(result.message || "Saved");
          router.push(`/dashboard/clients/${result.id}`);
          router.refresh();
        });
      }}
    >
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-base font-semibold">Client information</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Client name" required error={errors.name?.[0]}>
            <Input value={values.name} onChange={(event) => set("name", event.target.value)} />
          </Field>
          <Field label="Company name" error={errors.companyName?.[0]}>
            <Input value={values.companyName} onChange={(event) => set("companyName", event.target.value)} />
          </Field>
          <Field label="Email" error={errors.email?.[0]}>
            <Input type="email" value={values.email} onChange={(event) => set("email", event.target.value)} />
          </Field>
          <Field label="Phone" error={errors.phone?.[0]}>
            <Input value={values.phone} onChange={(event) => set("phone", event.target.value)} />
          </Field>
          <Field label="Alternative phone" error={errors.altPhone?.[0]}>
            <Input value={values.altPhone} onChange={(event) => set("altPhone", event.target.value)} />
          </Field>
          <Field label="Website" error={errors.website?.[0]}>
            <Input value={values.website} onChange={(event) => set("website", event.target.value)} />
          </Field>
          <Field label="Country" error={errors.country?.[0]}>
            <Input value={values.country} onChange={(event) => set("country", event.target.value)} />
          </Field>
          <Field label="City" error={errors.city?.[0]}>
            <Input value={values.city} onChange={(event) => set("city", event.target.value)} />
          </Field>
          <Field label="Client type" required>
            <Select value={values.type} onChange={(event) => set("type", event.target.value)}>
              <option value="COMPANY">Company</option>
              <option value="INDIVIDUAL">Individual</option>
            </Select>
          </Field>
          <Field label="Status" required>
            <Select value={values.status} onChange={(event) => set("status", event.target.value)}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
              <option value="PROSPECT">Prospect</option>
              <option value="ARCHIVED">Archived</option>
            </Select>
          </Field>
          <Field label="Assigned manager">
            <Select value={values.managerId} onChange={(event) => set("managerId", event.target.value)}>
              <option value="">Unassigned</option>
              {managers.map((manager) => (
                <option key={manager.id} value={manager.id}>
                  {manager.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Full address">
            <Textarea value={values.address} onChange={(event) => set("address", event.target.value)} />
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
          {pending ? "Saving..." : id ? "Save changes" : "Create client"}
        </button>
        <button type="button" onClick={() => router.back()} className="h-10 rounded-lg border border-border bg-white px-4 text-sm">
          Cancel
        </button>
      </div>
    </form>
  );
}
