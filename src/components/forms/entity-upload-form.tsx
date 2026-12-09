"use client";

import { useRouter } from "next/navigation";
import { useRef, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import type { ActionResult } from "@/types/auth";

export function EntityUploadForm({
  entityId,
  fieldName,
  action,
}: {
  entityId: string;
  fieldName: "taskId" | "ticketId";
  action: (formData: FormData) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();

  return (
    <form
      className="flex flex-col gap-2 sm:flex-row sm:items-center"
      onSubmit={(event) => {
        event.preventDefault();
        const file = inputRef.current?.files?.[0];
        if (!file) {
          toast.error("Choose a file to upload.");
          return;
        }
        const formData = new FormData();
        formData.set(fieldName, entityId);
        formData.set("file", file);
        start(async () => {
          const result = await action(formData);
          if (!result.ok) {
            toastFailure(result, "Could not upload file.");
            return;
          }
          toast.success(result.message || "File uploaded.");
          if (inputRef.current) inputRef.current.value = "";
          router.refresh();
        });
      }}
    >
      <input ref={inputRef} type="file" className="text-sm" />
      <button disabled={pending} type="submit" className="h-10 shrink-0 rounded-lg border border-border bg-white px-4 text-sm font-medium disabled:opacity-60">
        {pending ? "Uploading..." : "Upload"}
      </button>
    </form>
  );
}