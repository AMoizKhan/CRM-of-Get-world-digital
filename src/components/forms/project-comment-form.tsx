"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { addProjectCommentAction } from "@/actions/projects";
import { Field, Textarea } from "@/components/ui/field";

export function ProjectCommentForm({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await addProjectCommentAction({ projectId, body });
          if (!result.ok) {
            setError(result.fieldErrors?.body?.[0] || result.error);
            toastFailure(result, "Could not add comment.");
            return;
          }
          toast.success(result.message || "Comment added.");
          setBody("");
          setError(undefined);
          router.refresh();
        });
      }}
    >
      <Field label="Add a comment" error={error}>
        <Textarea value={body} onChange={(event) => setBody(event.target.value)} className="min-h-24" />
      </Field>
      <button disabled={pending} className="mt-3 h-9 rounded-lg bg-primary px-3 text-sm font-medium text-white disabled:opacity-60">
        {pending ? "Posting..." : "Post comment"}
      </button>
    </form>
  );
}