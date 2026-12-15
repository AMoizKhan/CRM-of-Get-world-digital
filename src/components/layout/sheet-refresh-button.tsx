"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { toast } from "@/components/ui/toaster";
import { cn } from "@/lib/utils";

type SheetTarget = "leads" | "clients" | "users" | "all";

export function SheetRefreshButton({
  sheet,
  label = "Refresh from Sheet",
  className,
  onSynced,
}: {
  sheet: SheetTarget;
  label?: string;
  className?: string;
  onSynced?: () => void;
}) {
  const router = useRouter();
  const [syncing, setSyncing] = useState(false);

  async function handleRefresh() {
    setSyncing(true);
    try {
      const payload =
        sheet === "all"
          ? { action: "pull", forceSheetWins: true }
          : { action: "pull", sheet, forceSheetWins: true };

      const res = await fetch("/api/integrations/google-sheets/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        result?: { created: number; updated: number; softDeleted: number; recordCount: number };
        results?: Array<{ ok?: boolean; skipped?: boolean; created?: number; updated?: number; softDeleted?: number }>;
      };

      if (!res.ok || !json.ok) {
        toast.error(json.error || "Could not sync from Google Sheet.");
        return;
      }

      if (json.result) {
        const { created, updated, softDeleted, recordCount } = json.result;
        const changes: string[] = [];
        if (created > 0) changes.push(`${created} added`);
        if (updated > 0) changes.push(`${updated} updated`);
        if (softDeleted > 0) changes.push(`${softDeleted} removed`);
        toast.success(
          changes.length > 0
            ? `Synced from Google Sheet: ${changes.join(", ")} (${recordCount} total).`
            : `Up to date with Google Sheet (${recordCount} record${recordCount === 1 ? "" : "s"}).`,
        );
      } else if (Array.isArray(json.results)) {
        const active = json.results.filter((r) => !r.skipped && r.ok);
        const created = active.reduce((acc, r) => acc + (r.created || 0), 0);
        const updated = active.reduce((acc, r) => acc + (r.updated || 0), 0);
        toast.success(
          created + updated > 0
            ? `Synced Google Sheets into CRM: ${created} added, ${updated} updated.`
            : "CRM is up to date with Google Sheets.",
        );
      } else {
        toast.success("Synced from Google Sheet.");
      }

      if (onSynced) {
        onSynced();
      } else {
        router.refresh();
      }
    } catch {
      toast.error("Network error while syncing from Google Sheet.");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <button
      type="button"
      disabled={syncing}
      onClick={() => void handleRefresh()}
      className={cn(
        "inline-flex h-10 items-center gap-2 rounded-lg border border-border bg-white px-3.5 text-sm font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-60",
        className,
      )}
    >
      <RefreshCw className={cn("h-4 w-4 text-primary", syncing && "animate-spin")} />
      {syncing ? "Syncing..." : label}
    </button>
  );
}
