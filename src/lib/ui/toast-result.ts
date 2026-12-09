"use client";

import { toast } from "@/components/ui/toaster";

type Failed = {
  error?: string;
  fieldErrors?: Record<string, string[] | undefined>;
};

export function toastFailure(result: Failed, fallback: string) {
  const details = [...new Set(Object.values(result.fieldErrors || {}).flatMap((messages) => messages || []))];
  if (details.length > 1) {
    toast.error("Please fix the form.", { description: details.slice(0, 6).join("\n") });
    return;
  }
  toast.error(details[0] || result.error || fallback);
}
