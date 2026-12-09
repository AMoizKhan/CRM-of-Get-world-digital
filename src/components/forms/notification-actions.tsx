"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { markAllNotificationsReadAction, markNotificationReadAction } from "@/actions/notifications";

export function MarkNotificationReadButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="text-sm text-primary hover:underline disabled:opacity-60"
      onClick={() =>
        start(async () => {
          const result = await markNotificationReadAction(id);
          if (!result.ok) toastFailure(result, "Could not mark as read.");
          else router.refresh();
        })
      }
    >
      Mark read
    </button>
  );
}

export function MarkAllNotificationsReadButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="h-10 rounded-lg border border-border bg-white px-4 text-sm"
      onClick={() =>
        start(async () => {
          const result = await markAllNotificationsReadAction();
          if (!result.ok) toastFailure(result, "Could not mark all as read.");
          else {
            toast.success(result.message || "Done");
            router.refresh();
          }
        })
      }
    >
      {pending ? "Working..." : "Mark all read"}
    </button>
  );
}