"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { convertLeadAction } from "@/actions/leads";

export function ConvertLeadForm({ leadId, leadName }: { leadId: string; leadName: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await convertLeadAction(leadId);
          if (!result.ok) {
            toastFailure(result, "Could not convert the lead.");
            return;
          }
          toast.success(result.message || "Converted");
          router.push(`/dashboard/clients/${result.id}`);
          router.refresh();
        });
      }}
    >
      <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
        <p className="text-sm text-muted">
          This will create a new client record for <strong className="text-foreground">{leadName}</strong> with status{" "}
          <strong className="text-foreground">Prospect</strong> and mark the lead as <strong className="text-foreground">Won</strong>. Contact
          details and notes will be copied over.
        </p>
      </section>
      <div className="flex gap-3">
        <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
          {pending ? "Converting..." : "Convert to client"}
        </button>
        <button type="button" onClick={() => router.back()} className="h-10 rounded-lg border border-border bg-white px-4 text-sm">
          Cancel
        </button>
      </div>
    </form>
  );
}