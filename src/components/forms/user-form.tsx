"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { saveTeamMemberAction, saveUserAction } from "@/actions/users";
import { Field, Input, Select } from "@/components/ui/field";
import type { UserInput } from "@/lib/validation/schemas";

const empty: UserInput = {
  name: "",
  email: "",
  phone: "",
  designation: "",
  department: "",
  joiningDate: "",
  roleId: "",
  status: "ACTIVE",
  password: "",
};

export function UserForm({
  id,
  initial,
  roles,
  mode,
}: {
  id?: string;
  initial?: UserInput;
  roles: { id: string; name: string }[];
  mode: "team" | "users";
}) {
  const router = useRouter();
  const [values, setValues] = useState<UserInput>(initial || empty);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();
  const set = (key: keyof UserInput, value: string) => setValues((current) => ({ ...current, [key]: value }));
  const save = mode === "team" ? saveTeamMemberAction : saveUserAction;
  const base = mode === "team" ? "/dashboard/team" : "/dashboard/users";

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await save(id || null, values);
          if (!result.ok) {
            setErrors(result.fieldErrors || {});
            toastFailure(result, "Could not save.");
            return;
          }
          toast.success(result.message || "Saved");
          router.push(`${base}/${result.id}`);
          router.refresh();
        });
      }}
    >
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-base font-semibold">Account</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Full name" required error={errors.name?.[0]}>
            <Input value={values.name} onChange={(event) => set("name", event.target.value)} />
          </Field>
          <Field label="Email" required error={errors.email?.[0]}>
            <Input type="email" value={values.email} onChange={(event) => set("email", event.target.value)} />
          </Field>
          <Field label="Phone" error={errors.phone?.[0]}>
            <Input value={values.phone} onChange={(event) => set("phone", event.target.value)} />
          </Field>
          <Field label="Designation" error={errors.designation?.[0]}>
            <Input value={values.designation} onChange={(event) => set("designation", event.target.value)} />
          </Field>
          <Field label="Department" error={errors.department?.[0]}>
            <Input value={values.department} onChange={(event) => set("department", event.target.value)} />
          </Field>
          <Field label="Joining date" error={errors.joiningDate?.[0]}>
            <Input type="date" value={values.joiningDate || ""} onChange={(event) => set("joiningDate", event.target.value)} />
          </Field>
          <Field label="Role" required error={errors.roleId?.[0]}>
            <Select value={values.roleId} onChange={(event) => set("roleId", event.target.value)}>
              <option value="">Select role</option>
              {roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name.replaceAll("_", " ")}
                </option>
              ))}
            </Select>
          </Field>
          {mode === "users" ? (
            <Field label="Status" required>
              <Select value={values.status} onChange={(event) => set("status", event.target.value)}>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
                <option value="SUSPENDED">Suspended</option>
              </Select>
            </Field>
          ) : null}
          <Field label={id ? "New password (optional)" : "Password"} required={!id} error={errors.password?.[0]}>
            <Input type="password" autoComplete="new-password" value={values.password} onChange={(event) => set("password", event.target.value)} />
          </Field>
        </div>
      </section>
      <div className="flex gap-3">
        <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Saving..." : id ? "Save changes" : "Create"}
        </button>
        <button type="button" onClick={() => router.back()} className="h-10 rounded-lg border border-border bg-white px-4 text-sm">
          Cancel
        </button>
      </div>
    </form>
  );
}