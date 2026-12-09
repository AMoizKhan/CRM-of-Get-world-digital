"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { uploadDocumentAction } from "@/actions/documents";
import { Field, Select } from "@/components/ui/field";

export function DocumentUploadForm({
  clients,
  projects,
}: {
  clients: { id: string; name: string }[];
  projects: { id: string; name: string; code: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [category, setCategory] = useState("OTHER");
  const [clientId, setClientId] = useState("");
  const [projectId, setProjectId] = useState("");

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        formData.set("category", category);
        if (clientId) formData.set("clientId", clientId);
        if (projectId) formData.set("projectId", projectId);
        start(async () => {
          const result = await uploadDocumentAction(formData);
          if (!result.ok) {
            toastFailure(result, "Upload failed.");
            return;
          }
          toast.success(result.message || "Uploaded");
          router.push(`/dashboard/documents/${result.id}`);
          router.refresh();
        });
      }}
    >
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="File" required>
            <input name="file" type="file" required className="block w-full text-sm" />
          </Field>
          <Field label="Category" required>
            <Select value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="CONTRACT">Contract</option>
              <option value="PROPOSAL">Proposal</option>
              <option value="INVOICE">Invoice</option>
              <option value="RECEIPT">Receipt</option>
              <option value="BRIEF">Brief</option>
              <option value="IDENTITY">Identity</option>
              <option value="OTHER">Other</option>
            </Select>
          </Field>
          <Field label="Client">
            <Select value={clientId} onChange={(event) => setClientId(event.target.value)}>
              <option value="">None</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Project">
            <Select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
              <option value="">None</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.code} · {project.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </section>
      <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
        {pending ? "Uploading..." : "Upload document"}
      </button>
    </form>
  );
}