"use client";

import { useCallback, useState } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  PlugZap,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { toast } from "@/components/ui/toaster";

interface SheetSummary {
  sheetKey: string;
  label: string;
  state: "idle" | "syncing" | "healthy" | "degraded" | "conflict" | "unconfigured";
  configured: boolean;
  tabName: string;
  spreadsheetIdPreview: string | null;
  lastPushAt: string | null;
  lastPullAt: string | null;
  lastWebhookAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
  recordCount: number;
  openConflicts: number;
}

interface ConflictItem {
  id: string;
  sheetKey: string;
  recordId: string;
  detectedAt: string;
  crmUpdatedAt: string;
  sheetUpdatedAt: string;
  crmData: Record<string, string>;
  sheetData: Record<string, string>;
}

interface LogItem {
  id: string;
  timestamp: string;
  sheetKey: string;
  direction: string;
  action: string;
  recordId?: string;
  status: "ok" | "conflict" | "error" | "skipped";
  message: string;
}

export interface StatusResponse {
  ok?: boolean;
  generatedAt: string;
  sheets: SheetSummary[];
  openConflictsCount: number;
  conflicts?: ConflictItem[];
  recentLogs?: LogItem[];
  error?: string;
}

function fmtTime(iso: string | null) {
  if (!iso) return "Never";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

function stateBadge(state: SheetSummary["state"]) {
  switch (state) {
    case "healthy":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "conflict":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "degraded":
      return "bg-rose-50 text-rose-700 border-rose-200";
    case "idle":
      return "bg-blue-50 text-blue-700 border-blue-200";
    default:
      return "bg-slate-100 text-slate-600 border-slate-200";
  }
}

export function GoogleSheetsSyncPanel({ initialStatus }: { initialStatus: StatusResponse }) {
  const [data, setData] = useState<StatusResponse>(initialStatus);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/integrations/google-sheets/status", { cache: "no-store" });
      const json = (await res.json()) as StatusResponse;
      if (res.ok && json.ok) {
        setData(json);
      } else {
        toast.error(json.error || "Could not load Google Sheets sync status.");
      }
    } catch {
      toast.error("Failed to fetch Google Sheets sync status.");
    }
  }, []);

  async function runTestConnections() {
    setBusyAction("test");
    try {
      const res = await fetch("/api/integrations/google-sheets/test", { method: "POST" });
      const json = await res.json();
      if (json.ok) {
        toast.success("All configured Google Sheets connected successfully.");
      } else {
        const failed = (json.results || []).filter(
          (r: { configured?: boolean; connected?: boolean }) => r.configured && !r.connected,
        ).length;
        toast.error(`${failed} sheet connection(s) need attention. Check details below.`);
      }
      await loadStatus();
    } catch {
      toast.error("Connection test failed.");
    } finally {
      setBusyAction(null);
    }
  }

  async function runSync(action: "pull" | "push", sheet?: string) {
    const key = `${action}:${sheet || "all"}`;
    setBusyAction(key);
    try {
      const res = await fetch("/api/integrations/google-sheets/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...(sheet ? { sheet } : {}) }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        toast.success(
          action === "pull"
            ? "Synced changes from Google Sheets into Supabase CRM."
            : "Pushed Supabase CRM records to Google Sheets.",
        );
      } else {
        toast.error(json.error || "Some sheets could not sync. Check the error log below.");
      }
      await loadStatus();
    } catch {
      toast.error("Sync request failed.");
    } finally {
      setBusyAction(null);
    }
  }

  async function resolveConflict(conflictId: string, resolution: "crm_wins" | "sheet_wins" | "dismissed") {
    setBusyAction(`conflict:${conflictId}`);
    try {
      const res = await fetch("/api/integrations/google-sheets/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resolve_conflict", conflictId, resolution }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        toast.success(`Conflict resolved (${resolution.replace("_", " ")}).`);
        await loadStatus();
      } else {
        toast.error(json.error || "Could not resolve conflict.");
      }
    } catch {
      toast.error("Conflict resolution failed.");
    } finally {
      setBusyAction(null);
    }
  }

  const allSheets = data.sheets ?? [];
  const anyConfigured = allSheets.some((s) => s.configured);
  const sheets = anyConfigured ? allSheets.filter((s) => s.configured) : allSheets;
  const conflicts = data.conflicts ?? [];
  const logs = data.recentLogs ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Google Sheets Two-Way Sync</h2>
          <p className="text-xs text-muted">
            Supabase is the primary CRM database. Changes sync automatically in both directions with duplicate and newer-edit protection.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void runTestConnections()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <PlugZap className="h-3.5 w-3.5" />
            {busyAction === "test" ? "Testing..." : "Test connections"}
          </button>
          <button
            type="button"
            disabled={busyAction !== null || !anyConfigured}
            onClick={() => void runSync("pull")}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <ArrowDownToLine className="h-3.5 w-3.5" />
            {busyAction === "pull:all" ? "Pulling..." : "Pull Sheet → CRM"}
          </button>
          <button
            type="button"
            disabled={busyAction !== null || !anyConfigured}
            onClick={() => void runSync("push")}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-white disabled:opacity-50"
          >
            <ArrowUpFromLine className="h-3.5 w-3.5" />
            {busyAction === "push:all" ? "Pushing..." : "Push CRM → Sheet"}
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void loadStatus()}
            aria-label="Refresh status"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {!anyConfigured ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-900">
          <p className="font-semibold">Google Sheets credentials not configured yet</p>
          <p className="mt-1 text-xs leading-relaxed text-amber-800">
            Add <code className="rounded bg-amber-100 px-1 py-0.5">GOOGLE_SERVICE_ACCOUNT_EMAIL</code>,{" "}
            <code className="rounded bg-amber-100 px-1 py-0.5">GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY</code>, and either{" "}
            <code className="rounded bg-amber-100 px-1 py-0.5">GOOGLE_SPREADSHEET_ID</code> (shared sheet with tabs) or individual{" "}
            <code className="rounded bg-amber-100 px-1 py-0.5">GOOGLE_SHEET_*_ID</code> values in server environment variables, then share the sheet with the service account email.
          </p>
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {sheets.map((sheet) => (
          <div key={sheet.sheetKey} className="rounded-xl border border-border bg-slate-50/50 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-900">{sheet.label}</p>
                <p className="text-xs text-muted">
                  Tab: <span className="font-medium text-slate-700">{sheet.tabName}</span>
                  {sheet.spreadsheetIdPreview ? ` · ID ${sheet.spreadsheetIdPreview}` : ""}
                </p>
              </div>
              <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize ${stateBadge(sheet.state)}`}>
                {sheet.state}
              </span>
            </div>

            <dl className="mt-3 space-y-1 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-muted">Last CRM → Sheet</dt>
                <dd className="text-slate-700">{fmtTime(sheet.lastPushAt)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">Last Sheet → CRM</dt>
                <dd className="text-slate-700">{fmtTime(sheet.lastWebhookAt || sheet.lastPullAt)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">Open conflicts</dt>
                <dd className={sheet.openConflicts > 0 ? "font-semibold text-amber-700" : "text-slate-700"}>
                  {sheet.openConflicts}
                </dd>
              </div>
            </dl>

            {sheet.lastError ? (
              <p className="mt-2.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">
                {sheet.lastError}
              </p>
            ) : null}

            {sheet.configured ? (
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void runSync("pull", sheet.sheetKey)}
                  className="flex-1 rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Pull
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void runSync("push", sheet.sheetKey)}
                  className="flex-1 rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Push
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      {conflicts.length > 0 ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-amber-700">
            <ShieldAlert className="h-4 w-4" />
            <h3 className="text-sm font-semibold">Sync Conflicts ({conflicts.length})</h3>
          </div>
          {conflicts.map((conflict) => (
            <div key={conflict.id} className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-slate-900">
                  {conflict.sheetKey.toUpperCase()} · Record {conflict.recordId}
                </p>
                <span className="text-muted">
                  CRM updated {fmtTime(conflict.crmUpdatedAt)} vs Sheet {fmtTime(conflict.sheetUpdatedAt)}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void resolveConflict(conflict.id, "crm_wins")}
                  className="rounded-lg bg-primary px-3 py-1.5 font-semibold text-white disabled:opacity-50"
                >
                  Keep CRM (push to Sheet)
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void resolveConflict(conflict.id, "sheet_wins")}
                  className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-50 disabled:opacity-50"
                >
                  Accept Sheet (update CRM)
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void resolveConflict(conflict.id, "dismissed")}
                  className="rounded-lg border border-border bg-white px-3 py-1.5 font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <div>
        <h3 className="mb-2 text-sm font-semibold text-slate-900">Recent Sync Events</h3>
        {logs.length === 0 ? (
          <p className="text-xs text-muted">No sync events recorded yet in this server session.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-semibold">Time</th>
                  <th className="px-3 py-2 font-semibold">Sheet</th>
                  <th className="px-3 py-2 font-semibold">Direction</th>
                  <th className="px-3 py-2 font-semibold">Status</th>
                  <th className="px-3 py-2 font-semibold">Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-white">
                {logs.slice(0, 20).map((entry) => (
                  <tr key={entry.id}>
                    <td className="whitespace-nowrap px-3 py-2 text-muted">{fmtTime(entry.timestamp)}</td>
                    <td className="px-3 py-2 font-medium capitalize text-slate-800">{entry.sheetKey}</td>
                    <td className="px-3 py-2 text-slate-600">{entry.direction.replaceAll("_", " ")}</td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-1 font-medium">
                        {entry.status === "ok" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        ) : entry.status === "conflict" ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                        ) : entry.status === "error" ? (
                          <XCircle className="h-3.5 w-3.5 text-rose-600" />
                        ) : null}
                        {entry.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-700">{entry.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
