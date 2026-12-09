"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "@/components/ui/toaster";
import { toastFailure } from "@/lib/ui/toast-result";
import { toggleMilestoneAction } from "@/actions/projects";

export function MilestoneToggleButton({
  projectId,
  milestoneId,
  completed,
}: {
  projectId: string;
  milestoneId: string;
  completed: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await toggleMilestoneAction(projectId, milestoneId);
          if (!result.ok) {
            toastFailure(result, "Could not update milestone.");
            return;
          }
          router.refresh();
        })
      }
      className="text-sm font-medium text-primary hover:underline disabled:opacity-60"
    >
      {pending ? "Saving..." : completed ? "Mark incomplete" : "Mark complete"}
    </button>
  );
}