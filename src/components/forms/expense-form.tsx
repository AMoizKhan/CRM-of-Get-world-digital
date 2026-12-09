"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { saveExpenseAction } from "@/actions/expenses";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { ExpenseInput } from "@/lib/validation/schemas";

export function ExpenseForm({ id, initial }: { id?: string; initial?: ExpenseInput }) {
  const router = useRouter();
  const [values, setValues] = useState<ExpenseInput>(
    initial || {
      title: "",
      category: "SOFTWARE",
      amount: "",
      date: new Date().toISOString().slice(0, 10),
      method: "BANK_TRANSFER",
      description: "",
    },
  );
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-4 rounded-xl border border-border bg-white p-5 shadow-sm"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await saveExpenseAction(id || null, values);
          if (!result.ok) {
            toastFailure(result, "Could not save the expense.");
            return;
          }
          toast.success(result.message || "Saved");
          router.push(`/dashboard/expenses/${result.id}`);
          router.refresh();
        });
      }}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Title" required>
          <Input value={values.title} onChange={(event) => setValues({ ...values, title: event.target.value })} />
        </Field>
        <Field label="Category" required>
          <Select value={values.category} onChange={(event) => setValues({ ...values, category: event.target.value as ExpenseInput["category"] })}>
            {["SOFTWARE", "HOSTING", "MARKETING", "SALARIES", "OFFICE", "HARDWARE", "OTHER"].map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Amount" required>
          <Input value={values.amount} onChange={(event) => setValues({ ...values, amount: event.target.value })} />
        </Field>
        <Field label="Date" required>
          <Input type="date" value={values.date} onChange={(event) => setValues({ ...values, date: event.target.value })} />
        </Field>
        <Field label="Payment method">
          <Select value={values.method} onChange={(event) => setValues({ ...values, method: event.target.value as ExpenseInput["method"] })}>
            {["BANK_TRANSFER", "CASH", "CARD", "PAYPAL", "STRIPE", "OTHER"].map((method) => (
              <option key={method} value={method}>
                {method.replaceAll("_", " ")}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Description">
        <Textarea value={values.description} onChange={(event) => setValues({ ...values, description: event.target.value })} />
      </Field>
      <div className="flex gap-3">
        <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Saving..." : id ? "Save expense" : "Add expense"}
        </button>
        <button type="button" className="h-10 rounded-lg border border-border px-4 text-sm" onClick={() => router.back()}>
          Cancel
        </button>
      </div>
    </form>
  );
}
