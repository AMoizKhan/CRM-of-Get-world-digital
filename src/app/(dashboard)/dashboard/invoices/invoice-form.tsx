"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { saveInvoiceAction } from "@/actions/invoices";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { calculateInvoice, formatMoney } from "@/lib/money";
import type { InvoiceInput } from "@/lib/validation/schemas";

type ClientOption = { id: string; name: string; companyName: string | null };
type ProjectOption = { id: string; name: string; code: string; clientId: string };

export function InvoiceForm({
  id,
  currency,
  clients,
  projects,
  initial,
}: {
  id?: string;
  currency: string;
  clients: ClientOption[];
  projects: ProjectOption[];
  initial: InvoiceInput;
}) {
  const router = useRouter();
  const [values, setValues] = useState<InvoiceInput>(initial);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [pending, start] = useTransition();

  const preview = useMemo(() => {
    try {
      return { ok: true as const, value: calculateInvoice({ lines: values.items, discount: values.discount || "0", taxRate: values.taxRate || "0" }) };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : "Check the line items." };
    }
  }, [values.items, values.discount, values.taxRate]);

  const clientProjects = projects.filter((project) => project.clientId === values.clientId);
  const linesReady = values.items.every((item) => item.description.trim() && item.quantity && item.unitPrice);

  function setItem(index: number, key: keyof InvoiceInput["items"][number], value: string) {
    setValues((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) => (itemIndex === index ? { ...item, [key]: value } : item)),
    }));
  }

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await saveInvoiceAction(id || null, values);
          if (!result.ok) {
            setErrors(result.fieldErrors || {});
            toastFailure(result, "Could not save the invoice.");
            return;
          }
          toast.success(result.message || "Saved");
          router.push(`/dashboard/invoices/${result.id}`);
          router.refresh();
        });
      }}
    >
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-base font-semibold">Invoice details</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Client" required error={errors.clientId?.[0]}>
            <Select
              value={values.clientId}
              onChange={(event) => {
                const clientId = event.target.value;
                setValues((current) => ({
                  ...current,
                  clientId,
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
          <Field label="Issue date" required error={errors.issueDate?.[0]}>
            <Input type="date" value={values.issueDate} onChange={(event) => setValues((current) => ({ ...current, issueDate: event.target.value }))} />
          </Field>
          <Field label="Due date" required error={errors.dueDate?.[0]}>
            <Input type="date" value={values.dueDate} onChange={(event) => setValues((current) => ({ ...current, dueDate: event.target.value }))} />
          </Field>
          <Field label={`Discount (${currency})`} error={errors.discount?.[0]}>
            <Input value={values.discount} onChange={(event) => setValues((current) => ({ ...current, discount: event.target.value }))} />
          </Field>
          <Field label="Tax rate (%)" error={errors.taxRate?.[0]}>
            <Input value={values.taxRate} onChange={(event) => setValues((current) => ({ ...current, taxRate: event.target.value }))} />
          </Field>
          <Field label="Status" required error={errors.status?.[0]}>
            <Select value={values.status} onChange={(event) => setValues((current) => ({ ...current, status: event.target.value as InvoiceInput["status"] }))}>
              <option value="DRAFT">Draft</option>
              <option value="SENT">Sent</option>
            </Select>
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Notes" error={errors.notes?.[0]}>
            <Textarea value={values.notes} onChange={(event) => setValues((current) => ({ ...current, notes: event.target.value }))} />
          </Field>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">Line items</h2>
          <button
            type="button"
            className="h-9 rounded-lg border border-border bg-white px-3 text-sm font-medium"
            onClick={() => setValues((current) => ({ ...current, items: [...current.items, { description: "", quantity: "1", unitPrice: "" }] }))}
          >
            Add line
          </button>
        </div>
        {errors.items?.[0] ? <p className="mb-3 text-xs text-danger">{errors.items[0]}</p> : null}
        <div className="space-y-4">
          {values.items.map((item, index) => (
            <div key={index} className="grid gap-3 border-b border-border pb-4 md:grid-cols-12">
              <div className="md:col-span-5">
                <Field label="Description" required error={errors[`items.${index}.description`]?.[0]}>
                  <Input value={item.description} onChange={(event) => setItem(index, "description", event.target.value)} />
                </Field>
              </div>
              <div className="md:col-span-2">
                <Field label="Qty" required error={errors[`items.${index}.quantity`]?.[0]}>
                  <Input value={item.quantity} onChange={(event) => setItem(index, "quantity", event.target.value)} />
                </Field>
              </div>
              <div className="md:col-span-2">
                <Field label="Unit price" required error={errors[`items.${index}.unitPrice`]?.[0]}>
                  <Input value={item.unitPrice} onChange={(event) => setItem(index, "unitPrice", event.target.value)} />
                </Field>
              </div>
              <div className="flex items-end justify-between gap-3 md:col-span-3">
                <p className="pb-2 text-sm text-muted">{preview.ok ? formatMoney(preview.value.lines[index]?.amount || "0", currency) : "—"}</p>
                {values.items.length > 1 ? (
                  <button type="button" className="pb-2 text-sm font-medium text-danger" onClick={() => setValues((current) => ({ ...current, items: current.items.filter((_, itemIndex) => itemIndex !== index) }))}>
                    Remove
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4 ml-auto max-w-sm space-y-2 text-sm">
          {preview.ok ? (
            <>
              <Total label="Subtotal" value={formatMoney(preview.value.subtotal, currency)} />
              <Total label="Discount" value={formatMoney(preview.value.discount, currency)} />
              <Total label="Tax" value={formatMoney(preview.value.taxAmount, currency)} />
              <Total label="Total" value={formatMoney(preview.value.total, currency)} strong />
            </>
          ) : linesReady ? (
            <p className="text-danger">{preview.error}</p>
          ) : (
            <p className="text-muted">Totals are calculated when the lines are complete. The server recalculates them on save.</p>
          )}
        </div>
      </section>

      <div className="flex gap-3">
        <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Saving..." : id ? "Save changes" : "Create invoice"}
        </button>
        <button type="button" onClick={() => router.back()} className="h-10 rounded-lg border border-border bg-white px-4 text-sm">
          Cancel
        </button>
      </div>
    </form>
  );
}

function Total({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between border-t border-border pt-2 font-semibold" : "flex justify-between"}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
