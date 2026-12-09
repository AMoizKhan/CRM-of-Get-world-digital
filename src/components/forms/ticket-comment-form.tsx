"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { addTicketCommentAction } from "@/actions/tickets";
import { Field, Textarea } from "@/components/ui/field";

export function TicketCommentForm({
  ticketId,
  internal = false,
}: {
  ticketId: string;
  internal?: boolean;
}) {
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
          const result = await addTicketCommentAction({ ticketId, body, isInternal: internal });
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
      <Field label={internal ? "Add internal note" : "Reply to conversation"} error={error}>
        <Textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder={internal ? "Team-only note..." : "Reply visible on the ticket..."}
        />
      </Field>
      <button disabled={pending} className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-white disabled:opacity-60">
        {pending ? "Posting..." : internal ? "Add note" : "Post reply"}
      </button>
    </form>
  );
}