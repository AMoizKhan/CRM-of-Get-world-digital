"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { saveExpenseAction } from "@/actions/expenses";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { ExpenseInput } from "@/lib/validation/schemas";

const categories = [
  ["SOFTWARE", "Software"],
  ["HOSTING", "Hosting"],
  ["MARKETING", "Marketing"],
  ["SALARIES", "Salaries"],
  ["OFFICE", "Office"],
  ["HARDWARE", "Hardware"],
  ["OTHER", "Other"],
] as const;

const methods = [
  ["BANK_TRANSFER", "Bank transfer"],
  ["CASH", "Cash"],
  ["CARD", "Card"],
  ["PAYPAL", "PayPal"],
  ["STRIPE", "Stripe"],
  ["OTHER", "Other"],
] as const;

export function ExpenseForm({ id, currency, initial }: { id?: string; currency: string; initial: ExpenseInput }) {
  const router = useRouter();
  const [values, setValues] = useState<ExpenseInput>(initial);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();
  const set = (key: keyof ExpenseInput, value: string) => setValues((current) => ({ ...current, [key]: value }));

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await saveExpenseAction(id || null, values);
          if (!result.ok) {
            setErrors(result.fieldErrors || {});
            toastFailure(result, "Could not save the expense.");
            return;
          }
          toast.success(result.message || "Saved");
          router.push(`/dashboard/expenses/${result.id}`);
          router.refresh();
        });
      }}
    >
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-base font-semibold">Expense</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Title" required error={errors.title?.[0]}>
            <Input value={values.title} onChange={(event) => set("title", event.target.value)} />
          </Field>
          <Field label="Category" required error={errors.category?.[0]}>
            <Select value={values.category} onChange={(event) => set("category", event.target.value)}>
              {categories.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={`Amount (${currency})`} required error={errors.amount?.[0]}>
            <Input value={values.amount} onChange={(event) => set("amount", event.target.value)} />
          </Field>
          <Field label="Date" required error={errors.date?.[0]}>
            <Input type="date" value={values.date} onChange={(event) => set("date", event.target.value)} />
          </Field>
          <Field label="Method" required error={errors.method?.[0]}>
            <Select value={values.method} onChange={(event) => set("method", event.target.value)}>
              {methods.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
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
          {pending ? "Saving..." : id ? "Save changes" : "Add expense"}
        </button>
        <button type="button" onClick={() => router.back()} className="h-10 rounded-lg border border-border bg-white px-4 text-sm">
          Cancel
        </button>
      </div>
    </form>
  );
}
