"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/types/auth";

export function ConfirmButton({
  label,
  confirm,
  action,
  redirectTo,
  className,
}: {
  label: string;
  confirm: string;
  action: () => Promise<ActionResult>;
  redirectTo?: string;
  className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn("text-sm font-medium text-danger hover:underline", className)}
      >
        {label}
      </button>
      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 text-left">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Confirm {label}</h2>
            <p className="mt-2 text-sm text-muted">{confirm}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="h-10 rounded-lg border border-border px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                onClick={() => setOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={pending}
                className="h-10 rounded-lg bg-danger px-4 text-sm font-medium text-white disabled:opacity-60"
                onClick={() =>
                  start(async () => {
                    const result = await action();
                    if (!result.ok) {
                      toastFailure(result, "Could not complete that action.");
                      return;
                    }
                    toast.success(result.message || "Deleted.");
                    setOpen(false);
                    if (redirectTo) {
                      router.push(redirectTo);
                    } else {
                      router.refresh();
                    }
                  })
                }
              >
                {pending ? "Working..." : label}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
