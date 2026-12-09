"use client";

import { useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { sendInvoiceEmailAction } from "@/actions/invoices";

export function EmailInvoiceButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="inline-flex h-10 items-center rounded-lg border border-border bg-white px-4 text-sm font-medium disabled:opacity-60"
      onClick={() =>
        start(async () => {
          const result = await sendInvoiceEmailAction(id);
          if (!result.ok) {
            toastFailure(result, "Could not send the invoice.");
            return;
          }
          toast.success(result.message || "Invoice emailed.");
        })
      }
    >
      {pending ? "Sending..." : "Email invoice"}
    </button>
  );
}
