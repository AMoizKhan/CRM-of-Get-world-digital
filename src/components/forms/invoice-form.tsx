"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { saveInvoiceAction } from "@/actions/invoices";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import type { InvoiceInput } from "@/lib/validation/schemas";

type Option = { id: string; name: string };

const blankItem = { description: "", quantity: "1", unitPrice: "0.00" };

export function InvoiceForm({
  id,
  initial,
  clients,
  projects,
}: {
  id?: string;
  initial?: InvoiceInput;
  clients: Option[];
  projects: Option[];
}) {
  const router = useRouter();
  const [values, setValues] = useState<InvoiceInput>(
    initial || {
      clientId: "",
      projectId: "",
      issueDate: new Date().toISOString().slice(0, 10),
      dueDate: new Date().toISOString().slice(0, 10),
      discount: "0",
      taxRate: "0",
      notes: "",
      status: "DRAFT",
      items: [blankItem],
    },
  );
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await saveInvoiceAction(id || null, values);
          if (!result.ok) {
            toastFailure(result, "Could not save the invoice.");
            return;
          }
          toast.success(result.message || "Saved");
          router.push(`/dashboard/invoices/${result.id}`);
          router.refresh();
        });
      }}
    >
      <section className="space-y-4 rounded-xl border border-border bg-white p-5 shadow-sm">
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
          <Field label="Project">
            <Select value={values.projectId} onChange={(event) => setValues({ ...values, projectId: event.target.value })}>
              <option value="">None</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Issue date" required>
            <Input type="date" value={values.issueDate} onChange={(event) => setValues({ ...values, issueDate: event.target.value })} />
          </Field>
          <Field label="Due date" required>
            <Input type="date" value={values.dueDate} onChange={(event) => setValues({ ...values, dueDate: event.target.value })} />
          </Field>
          <Field label="Discount">
            <Input value={values.discount} onChange={(event) => setValues({ ...values, discount: event.target.value })} />
          </Field>
          <Field label="Tax rate (%)">
            <Input value={values.taxRate} onChange={(event) => setValues({ ...values, taxRate: event.target.value })} />
          </Field>
          <Field label="Status">
            <Select value={values.status} onChange={(event) => setValues({ ...values, status: event.target.value as InvoiceInput["status"] })}>
              <option value="DRAFT">Draft</option>
              <option value="SENT">Sent</option>
            </Select>
          </Field>
        </div>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Line items</h2>
            <button
              type="button"
              className="text-sm font-medium text-primary"
              onClick={() => setValues({ ...values, items: [...values.items, { ...blankItem }] })}
            >
              Add line
            </button>
          </div>
          {values.items.map((item, index) => (
            <div key={index} className="grid gap-2 md:grid-cols-4">
              <Input
                placeholder="Description"
                value={item.description}
                onChange={(event) => {
                  const items = [...values.items];
                  items[index] = { ...item, description: event.target.value };
                  setValues({ ...values, items });
                }}
              />
              <Input
                placeholder="Quantity"
                value={item.quantity}
                onChange={(event) => {
                  const items = [...values.items];
                  items[index] = { ...item, quantity: event.target.value };
                  setValues({ ...values, items });
                }}
              />
              <Input
                placeholder="Unit price"
                value={item.unitPrice}
                onChange={(event) => {
                  const items = [...values.items];
                  items[index] = { ...item, unitPrice: event.target.value };
                  setValues({ ...values, items });
                }}
              />
              <button
                type="button"
                className="text-sm text-danger"
                onClick={() => setValues({ ...values, items: values.items.filter((_, itemIndex) => itemIndex !== index) })}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
        <Field label="Notes">
          <Textarea value={values.notes} onChange={(event) => setValues({ ...values, notes: event.target.value })} />
        </Field>
      </section>
      <div className="flex gap-3">
        <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Saving..." : id ? "Save invoice" : "Create invoice"}
        </button>
        <button type="button" className="h-10 rounded-lg border border-border px-4 text-sm" onClick={() => router.back()}>
          Cancel
        </button>
      </div>
    </form>
  );
}
