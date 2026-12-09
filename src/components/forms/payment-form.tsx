"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { savePaymentAction } from "@/actions/payments";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { PaymentInput } from "@/lib/validation/schemas";

type Option = { id: string; name: string };

export function PaymentForm({
  id,
  initial,
  clients,
  invoices,
  projects,
}: {
  id?: string;
  initial?: PaymentInput;
  clients: Option[];
  invoices: Option[];
  projects: Option[];
}) {
  const router = useRouter();
  const [values, setValues] = useState<PaymentInput>(
    initial || {
      idempotencyKey: crypto.randomUUID(),
      clientId: "",
      invoiceId: "",
      projectId: "",
      amount: "",
      method: "BANK_TRANSFER",
      status: "COMPLETED",
      paidAt: new Date().toISOString().slice(0, 10),
      notes: "",
    },
  );
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-4 rounded-xl border border-border bg-white p-5 shadow-sm"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await savePaymentAction(id || null, values);
          if (!result.ok) {
            toastFailure(result, "Could not save the payment.");
            return;
          }
          toast.success(result.message || "Saved");
          router.push(`/dashboard/payments/${result.id}`);
          router.refresh();
        });
      }}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Client" required>
          <Select value={values.clientId} onChange={(event) => setValues({ ...values, clientId: event.target.value })}>
            <option value="">Select a client</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Invoice">
          <Select value={values.invoiceId} onChange={(event) => setValues({ ...values, invoiceId: event.target.value })}>
            <option value="">Not linked</option>
            {invoices.map((invoice) => (
              <option key={invoice.id} value={invoice.id}>
                {invoice.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Project">
          <Select value={values.projectId} onChange={(event) => setValues({ ...values, projectId: event.target.value })}>
            <option value="">Not linked</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Amount" required>
          <Input value={values.amount} onChange={(event) => setValues({ ...values, amount: event.target.value })} />
        </Field>
        <Field label="Method" required>
          <Select value={values.method} onChange={(event) => setValues({ ...values, method: event.target.value as PaymentInput["method"] })}>
            {["BANK_TRANSFER", "CASH", "CARD", "PAYPAL", "STRIPE", "OTHER"].map((method) => (
              <option key={method} value={method}>
                {method.replaceAll("_", " ")}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Status" required>
          <Select value={values.status} onChange={(event) => setValues({ ...values, status: event.target.value as PaymentInput["status"] })}>
            {["PENDING", "COMPLETED", "FAILED", "REFUNDED"].map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Paid on" required>
          <Input type="date" value={values.paidAt} onChange={(event) => setValues({ ...values, paidAt: event.target.value })} />
        </Field>
      </div>
      <Field label="Notes">
        <Textarea value={values.notes} onChange={(event) => setValues({ ...values, notes: event.target.value })} />
      </Field>
      <p className="text-xs text-muted">Card numbers are not collected. Record the method and amount only.</p>
      <div className="flex gap-3">
        <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Saving..." : id ? "Save payment" : "Record payment"}
        </button>
        <button type="button" className="h-10 rounded-lg border border-border px-4 text-sm" onClick={() => router.back()}>
          Cancel
        </button>
      </div>
    </form>
  );
}
