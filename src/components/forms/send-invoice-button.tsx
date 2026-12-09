"use client";

import { useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import type { ActionResult } from "@/types/auth";

export function SendInvoiceButton({ id, action }: { id: string; action: (id: string) => Promise<ActionResult> }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="text-sm font-medium text-primary disabled:opacity-60"
      onClick={() =>
        start(async () => {
          const result = await action(id);
          if (!result.ok) toastFailure(result, "Email was not sent.");
          else toast.success(result.message || "Sent");
        })
      }
    >
      {pending ? "Sending..." : "Email invoice"}
    </button>
  );
}
