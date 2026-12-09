"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { addTaskCommentAction } from "@/actions/tasks";
import { Field, Textarea } from "@/components/ui/field";

export function TaskCommentForm({ taskId }: { taskId: string }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const result = await addTaskCommentAction(taskId, { body });
          if (!result.ok) {
            setError(result.fieldErrors?.body?.[0] || result.error);
            toastFailure(result, "Could not add comment.");
            return;
          }
          setBody("");
          setError(undefined);
          toast.success(result.message || "Comment added.");
          router.refresh();
        });
      }}
    >
      <Field label="Add comment" error={error}>
        <Textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="Write an update for the team..." />
      </Field>
      <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
        {pending ? "Posting..." : "Post comment"}
      </button>
    </form>
  );
}