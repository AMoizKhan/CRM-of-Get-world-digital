"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { savePaymentAction } from "@/actions/payments";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { PaymentInput } from "@/lib/validation/schemas";

const methods = [
  ["BANK_TRANSFER", "Bank transfer"],
  ["CASH", "Cash"],
  ["CARD", "Card"],
  ["PAYPAL", "PayPal"],
  ["STRIPE", "Stripe"],
  ["OTHER", "Other"],
] as const;

const statuses = [
  ["PENDING", "Pending"],
  ["COMPLETED", "Completed"],
  ["FAILED", "Failed"],
  ["REFUNDED", "Refunded"],
] as const;

type ClientOption = { id: string; name: string; companyName: string | null };
type ProjectOption = { id: string; name: string; code: string; clientId: string };
type InvoiceOption = { id: string; number: string; clientId: string; currency: string; status: string };

export function PaymentForm({
  id,
  currency,
  clients,
  projects,
  invoices,
  initial,
  initialKey,
}: {
  id?: string;
  currency: string;
  clients: ClientOption[];
  projects: ProjectOption[];
  invoices: InvoiceOption[];
  initial: Omit<PaymentInput, "idempotencyKey">;
  initialKey?: string;
}) {
  const router = useRouter();
  const [idempotencyKey] = useState(() => initialKey || crypto.randomUUID());
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();
  const clientProjects = projects.filter((project) => project.clientId === values.clientId);
  const clientInvoices = values.clientId ? invoices.filter((invoice) => invoice.clientId === values.clientId) : invoices;
  const selectedInvoice = invoices.find((invoice) => invoice.id === values.invoiceId);
  const amountCurrency = selectedInvoice?.currency || currency;

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await savePaymentAction(id || null, { ...values, idempotencyKey });
          if (!result.ok) {
            setErrors(result.fieldErrors || {});
            toastFailure(result, "Could not save the payment.");
            return;
          }
          toast.success(result.message || "Saved");
          router.push(`/dashboard/payments/${result.id}`);
          router.refresh();
        });
      }}
    >
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        <h2 className="mb-1 text-base font-semibold">Payment</h2>
        <p className="mb-4 text-sm text-muted">A repeated submit records this payment once. Card numbers are not stored.</p>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Client" required error={errors.clientId?.[0]}>
            <Select
              value={values.clientId}
              onChange={(event) => {
                const clientId = event.target.value;
                setValues((current) => ({
                  ...current,
                  clientId,
                  invoiceId: invoices.some((invoice) => invoice.id === current.invoiceId && invoice.clientId === clientId) ? current.invoiceId : "",
                  projectId: projects.some((project) => project.id === current.projectId && project.clientId === clientId) ? current.projectId : "",
                }));
              }}
            >
              <option value="">Select a client</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.companyName ? `${client.name} · ${client.companyName}` : client.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Invoice" error={errors.invoiceId?.[0]}>
            <Select
              value={values.invoiceId}
              onChange={(event) => {
                const invoiceId = event.target.value;
                const invoice = invoices.find((item) => item.id === invoiceId);
                setValues((current) => ({
                  ...current,
                  invoiceId,
                  clientId: invoice?.clientId || current.clientId,
                  projectId:
                    invoice && current.projectId && !projects.some((project) => project.id === current.projectId && project.clientId === invoice.clientId)
                      ? ""
                      : current.projectId,
                }));
              }}
            >
              <option value="">No invoice</option>
              {clientInvoices.map((invoice) => (
                <option key={invoice.id} value={invoice.id}>
                  {invoice.number} · {invoice.status.replaceAll("_", " ")}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Project" error={errors.projectId?.[0]}>
            <Select value={values.projectId} onChange={(event) => setValues((current) => ({ ...current, projectId: event.target.value }))}>
              <option value="">No project</option>
              {clientProjects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.code} · {project.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={`Amount (${amountCurrency})`} required error={errors.amount?.[0]}>
            <Input value={values.amount} onChange={(event) => setValues((current) => ({ ...current, amount: event.target.value }))} />
          </Field>
          <Field label="Method" required error={errors.method?.[0]}>
            <Select value={values.method} onChange={(event) => setValues((current) => ({ ...current, method: event.target.value as PaymentInput["method"] }))}>
              {methods.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Status" required error={errors.status?.[0]}>
            <Select value={values.status} onChange={(event) => setValues((current) => ({ ...current, status: event.target.value as PaymentInput["status"] }))}>
              {statuses.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Paid date" required error={errors.paidAt?.[0]}>
            <Input type="date" value={values.paidAt} onChange={(event) => setValues((current) => ({ ...current, paidAt: event.target.value }))} />
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Notes" error={errors.notes?.[0]}>
            <Textarea value={values.notes} onChange={(event) => setValues((current) => ({ ...current, notes: event.target.value }))} />
          </Field>
        </div>
      </section>
      <div className="flex gap-3">
        <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Saving..." : id ? "Save changes" : "Record payment"}
        </button>
        <button type="button" onClick={() => router.back()} className="h-10 rounded-lg border border-border bg-white px-4 text-sm">
          Cancel
        </button>
      </div>
    </form>
  );
}
