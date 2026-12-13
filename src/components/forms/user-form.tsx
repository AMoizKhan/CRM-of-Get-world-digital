"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, ShieldCheck } from "lucide-react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { saveTeamMemberAction, saveUserAction } from "@/actions/users";
import { Field, Input, Select } from "@/components/ui/field";
import { PERMISSION_MODULES, ROLE_PERMISSIONS, modulesFromPermissions } from "@/lib/permissions/catalog";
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
  allowedModules: [],
};

export function UserForm({
  id,
  initial,
  roles,
  mode,
  isSuperAdmin = false,
}: {
  id?: string;
  initial?: UserInput;
  roles: { id: string; name: string }[];
  mode: "team" | "users";
  isSuperAdmin?: boolean;
}) {
  const router = useRouter();
  const [values, setValues] = useState<UserInput>({
    ...empty,
    ...initial,
    allowedModules: initial?.allowedModules ?? [],
  });
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [touchedModules, setTouchedModules] = useState(Boolean(id));
  const [pending, start] = useTransition();

  const save = mode === "team" ? saveTeamMemberAction : saveUserAction;
  const base = mode === "team" ? "/dashboard/team" : "/dashboard/users";

  const selectedRole = roles.find((r) => r.id === values.roleId);
  const isTargetSuperAdmin = selectedRole?.name === "SUPER_ADMIN";
  const selectableModules = PERMISSION_MODULES.filter((mod) => isSuperAdmin || !mod.superAdminOnly);
  const selectedModules = new Set(values.allowedModules ?? []);

  const set = (key: keyof UserInput, value: string) =>
    setValues((current) => ({ ...current, [key]: value }));

  const handleRoleChange = (nextRoleId: string) => {
    const nextRole = roles.find((r) => r.id === nextRoleId);
    setValues((current) => {
      if (!id && !touchedModules && nextRole && nextRole.name in ROLE_PERMISSIONS) {
        const defaults = modulesFromPermissions(
          ROLE_PERMISSIONS[nextRole.name as keyof typeof ROLE_PERMISSIONS],
        ).filter((key) => isSuperAdmin || !PERMISSION_MODULES.find((m) => m.key === key)?.superAdminOnly);
        return { ...current, roleId: nextRoleId, allowedModules: defaults };
      }
      return { ...current, roleId: nextRoleId };
    });
  };

  const toggleModule = (moduleKey: string) => {
    setTouchedModules(true);
    setValues((current) => {
      const next = new Set(current.allowedModules ?? []);
      if (next.has(moduleKey)) next.delete(moduleKey);
      else next.add(moduleKey);
      return { ...current, allowedModules: [...next] };
    });
  };

  const selectAllModules = () => {
    setTouchedModules(true);
    setValues((current) => ({
      ...current,
      allowedModules: selectableModules.map((m) => m.key),
    }));
  };

  const clearAllModules = () => {
    setTouchedModules(true);
    setValues((current) => ({
      ...current,
      allowedModules: [],
    }));
  };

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
      <section className="rounded-2xl border border-border bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-base font-semibold text-slate-900">Account</h2>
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
            <Select value={values.roleId} onChange={(event) => handleRoleChange(event.target.value)}>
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
            <Input
              type="password"
              autoComplete="new-password"
              placeholder="Minimum 4 characters"
              value={values.password}
              onChange={(event) => set("password", event.target.value)}
            />
          </Field>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Module Access Permissions</h2>
              <p className="text-xs text-muted">
                Checked modules give full access (view, add, edit, delete &amp; import). Unchecked modules stay hidden and return 403.
              </p>
            </div>
          </div>

          {!isTargetSuperAdmin ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={selectAllModules}
                className="rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-primary/40 hover:bg-primary-soft hover:text-primary"
              >
                Select all
              </button>
              <button
                type="button"
                onClick={clearAllModules}
                className="rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Clear all
              </button>
            </div>
          ) : null}
        </div>

        {isTargetSuperAdmin ? (
          <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-4 py-3 text-sm text-indigo-800">
            Super Admin accounts automatically have full access to every module in the CRM.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {selectableModules.map((mod) => {
              const checked = selectedModules.has(mod.key);
              return (
                <label
                  key={mod.key}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                    checked
                      ? "border-primary/60 bg-primary-soft/55 shadow-sm"
                      : "border-border bg-white hover:border-slate-300 hover:bg-slate-50/60"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleModule(mod.key)}
                    className="sr-only"
                  />
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                      checked
                        ? "border-primary bg-primary text-white"
                        : "border-slate-300 bg-white text-transparent"
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 leading-snug">
                    <p className="text-sm font-semibold text-slate-900">{mod.label}</p>
                    <p className="mt-0.5 text-xs text-muted">{mod.description}</p>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </section>

      <div className="flex gap-3">
        <button disabled={pending} className="h-10 rounded-xl bg-primary px-5 text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Saving..." : id ? "Save changes" : "Create"}
        </button>
        <button type="button" onClick={() => router.back()} className="h-10 rounded-xl border border-border bg-white px-4 text-sm">
          Cancel
        </button>
      </div>
    </form>
  );
}
