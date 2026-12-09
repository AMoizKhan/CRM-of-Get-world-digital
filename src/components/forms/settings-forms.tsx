"use client";

import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { changePasswordAction, saveCompanyAction, savePreferencesAction } from "@/actions/settings";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
const NOTIFIER_TYPES = [
  "NEW_TICKET",
  "TICKET_ASSIGNMENT",
  "TASK_ASSIGNMENT",
  "PROJECT_ASSIGNMENT",
  "UPCOMING_DEADLINE",
  "OVERDUE_TASK",
  "PAYMENT_RECEIVED",
  "INVOICE_DUE",
  "NEW_CLIENT",
  "GENERAL",
] as const;

export function CompanySettingsForm({
  initial,
}: {
  initial: {
    companyName: string;
    website: string;
    email: string;
    phone: string | null;
    address: string | null;
    invoicePrefix: string;
    currency: string;
    timezone: string;
    taxRate: string;
    invoiceNotes: string | null;
    logoStoredName: string | null;
  };
}) {
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        start(async () => {
          const result = await saveCompanyAction(formData);
          if (!result.ok) {
            toastFailure(result, "Could not save company settings.");
            return;
          }
          toast.success(result.message || "Saved");
        });
      }}
    >
      {initial.logoStoredName ? (
        <p className="text-sm text-muted">Current logo: {initial.logoStoredName}</p>
      ) : null}
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Company name" required>
          <Input name="companyName" defaultValue={initial.companyName} />
        </Field>
        <Field label="Website">
          <Input name="website" defaultValue={initial.website} />
        </Field>
        <Field label="Email" required>
          <Input name="email" type="email" defaultValue={initial.email} />
        </Field>
        <Field label="Phone">
          <Input name="phone" defaultValue={initial.phone || ""} />
        </Field>
        <Field label="Invoice prefix" required>
          <Input name="invoicePrefix" defaultValue={initial.invoicePrefix} />
        </Field>
        <Field label="Currency" required>
          <Input name="currency" defaultValue={initial.currency} maxLength={3} />
        </Field>
        <Field label="Timezone" required>
          <Input name="timezone" defaultValue={initial.timezone} />
        </Field>
        <Field label="Default tax rate (%)">
          <Input name="taxRate" defaultValue={initial.taxRate} />
        </Field>
        <Field label="Logo">
          <Input name="logo" type="file" accept="image/png,image/jpeg,image/webp" />
        </Field>
      </div>
      <Field label="Address">
        <Textarea name="address" defaultValue={initial.address || ""} />
      </Field>
      <Field label="Invoice notes">
        <Textarea name="invoiceNotes" defaultValue={initial.invoiceNotes || ""} />
      </Field>
      <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
        {pending ? "Saving..." : "Save company profile"}
      </button>
    </form>
  );
}

export function PasswordSettingsForm() {
  const [pending, start] = useTransition();
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNew] = useState("");

  return (
    <form
      className="max-w-md space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await changePasswordAction({ currentPassword, newPassword });
          if (!result.ok) {
            toastFailure(result, "Could not change password.");
            return;
          }
          toast.success(result.message || "Password updated.");
          setCurrent("");
          setNew("");
        });
      }}
    >
      <Field label="Current password" required>
        <Input type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrent(e.target.value)} />
      </Field>
      <Field label="New password" required>
        <Input type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNew(e.target.value)} />
      </Field>
      <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
        {pending ? "Saving..." : "Update password"}
      </button>
    </form>
  );
}

export function NotificationPreferencesForm({
  timezone,
  prefs,
}: {
  timezone: string;
  prefs: Record<string, boolean>;
}) {
  const [values, setValues] = useState(() =>
    Object.fromEntries(NOTIFIER_TYPES.map((type) => [type, prefs[type] !== false])) as Record<string, boolean>,
  );
  const [tz, setTz] = useState(timezone);
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await savePreferencesAction({ timezone: tz, prefs: values });
          if (!result.ok) {
            toastFailure(result, "Could not save preferences.");
            return;
          }
          toast.success(result.message || "Saved");
        });
      }}
    >
      <Field label="Timezone" required>
        <Input value={tz} onChange={(event) => setTz(event.target.value)} />
      </Field>
      <ul className="space-y-2">
        {NOTIFIER_TYPES.map((type) => (
          <li key={type}>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={values[type]}
                onChange={(event) => setValues((current) => ({ ...current, [type]: event.target.checked }))}
              />
              {type.replaceAll("_", " ")}
            </label>
          </li>
        ))}
      </ul>
      <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
        {pending ? "Saving..." : "Save notification preferences"}
      </button>
    </form>
  );
}