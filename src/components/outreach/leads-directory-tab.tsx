"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  Mail,
  Search,
  Send,
  Upload,
} from "lucide-react";
import { toast } from "@/components/ui/toaster";

export interface EnrichedLeadRow {
  kind: "lead" | "client";
  id: string;
  key: string;
  name: string;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  source: string;
  lastActivityIso: string;
  emailValid: boolean;
  emailInvalidReason: string | null;
  isDuplicateEmail: boolean;
  eligibilityLabel: string;
  eligibilityKey:
    | "ELIGIBLE"
    | "CONTACTED"
    | "REPLIED"
    | "SUPPRESSED"
    | "FAILED"
    | "EXCLUDED";
  optedOut: boolean;
  replied: boolean;
  lastError: string | null;
  followUpStep: number;
  followUpStatus: string;
}

type SortField = "name" | "company" | "status" | "source" | "lastActivity" | "eligibility";

const PAGE_SIZE = 25;

function fmtDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatSource(source: string) {
  return source
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function leadStatusTone(status: string) {
  switch (status) {
    case "NEW":
      return "bg-blue-50 text-blue-700 ring-1 ring-blue-200/80";
    case "CONTACTED":
      return "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/80";
    case "QUALIFIED":
      return "bg-violet-50 text-violet-700 ring-1 ring-violet-200/80";
    case "PROPOSAL_SENT":
      return "bg-amber-50 text-amber-800 ring-1 ring-amber-200/80";
    case "WON":
    case "ACTIVE":
      return "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80";
    case "LOST":
    case "ARCHIVED":
      return "bg-slate-100 text-slate-600 ring-1 ring-slate-200";
    default:
      return "bg-slate-100 text-slate-700 ring-1 ring-slate-200";
  }
}

function eligibilityTone(key: EnrichedLeadRow["eligibilityKey"]) {
  switch (key) {
    case "ELIGIBLE":
      return "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200";
    case "CONTACTED":
      return "bg-blue-50 text-blue-700 ring-1 ring-blue-200";
    case "REPLIED":
      return "bg-teal-50 text-teal-700 ring-1 ring-teal-200";
    case "SUPPRESSED":
      return "bg-amber-50 text-amber-800 ring-1 ring-amber-200";
    case "FAILED":
      return "bg-rose-50 text-rose-700 ring-1 ring-rose-200";
    default:
      return "bg-slate-100 text-slate-600 ring-1 ring-slate-200";
  }
}

function escapeCsvCell(val: string | null | undefined) {
  const s = (val ?? "").replace(/\r?\n/g, " ");
  if (s.includes(",") || s.includes('"')) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}

function SortIcon({ active, dir }: { active: boolean; dir: "asc" | "desc" }) {
  if (!active) return <ArrowUpDown className="h-3 w-3 text-slate-300" />;
  return dir === "asc" ? (
    <ArrowUp className="h-3 w-3 text-indigo-600" />
  ) : (
    <ArrowDown className="h-3 w-3 text-indigo-600" />
  );
}

export function LeadsDirectoryTab({
  rows,
  canManage,
  canImportLeads,
  smtpConfigured,
  isPending,
  onComposeSingle,
  onBulkSend,
  onBulkEligibility,
  onQuickStatus,
  onRefresh,
}: {
  rows: EnrichedLeadRow[];
  canManage: boolean;
  canImportLeads: boolean;
  smtpConfigured: boolean;
  isPending: boolean;
  onComposeSingle: (rowKey: string) => void;
  onBulkSend: (keys: string[]) => void;
  onBulkEligibility: (keys: string[], eligible: boolean) => void;
  onQuickStatus: (target: { kind: "lead" | "client"; id: string }, patch: { replied?: boolean; optedOut?: boolean }) => void;
  onRefresh: () => void;
}) {
  const [includeClients, setIncludeClients] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [sourceFilter, setSourceFilter] = useState("ALL");
  const [eligibilityFilter, setEligibilityFilter] = useState<string>("ALL");
  const [sortField, setSortField] = useState<SortField>("lastActivity");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const scopedRows = useMemo(
    () => (includeClients ? rows : rows.filter((r) => r.kind === "lead")),
    [rows, includeClients],
  );

  const statuses = useMemo(
    () => Array.from(new Set(scopedRows.map((r) => r.status))).sort(),
    [scopedRows],
  );
  const sources = useMemo(
    () => Array.from(new Set(scopedRows.map((r) => r.source))).sort(),
    [scopedRows],
  );

  const invalidCount = useMemo(() => scopedRows.filter((r) => !r.emailValid).length, [scopedRows]);
  const duplicateCount = useMemo(() => scopedRows.filter((r) => r.isDuplicateEmail).length, [scopedRows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedRows.filter((r) => {
      if (statusFilter !== "ALL" && r.status !== statusFilter) return false;
      if (sourceFilter !== "ALL" && r.source !== sourceFilter) return false;
      if (eligibilityFilter === "INVALID" && r.emailValid) return false;
      if (eligibilityFilter === "DUPLICATES" && !r.isDuplicateEmail) return false;
      if (
        eligibilityFilter !== "ALL" &&
        eligibilityFilter !== "INVALID" &&
        eligibilityFilter !== "DUPLICATES" &&
        r.eligibilityKey !== eligibilityFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        (r.companyName || "").toLowerCase().includes(q) ||
        (r.email || "").toLowerCase().includes(q) ||
        (r.phone || "").toLowerCase().includes(q)
      );
    });
  }, [scopedRows, search, statusFilter, sourceFilter, eligibilityFilter]);

  const sorted = useMemo(() => {
    const list = [...filtered];
    const dir = sortDir === "asc" ? 1 : -1;
    list.sort((a, b) => {
      switch (sortField) {
        case "name":
          return a.name.localeCompare(b.name) * dir;
        case "company":
          return (a.companyName || "").localeCompare(b.companyName || "") * dir;
        case "status":
          return a.status.localeCompare(b.status) * dir;
        case "source":
          return a.source.localeCompare(b.source) * dir;
        case "eligibility":
          return a.eligibilityLabel.localeCompare(b.eligibilityLabel) * dir;
        case "lastActivity":
        default:
          return (new Date(a.lastActivityIso).getTime() - new Date(b.lastActivityIso).getTime()) * dir;
      }
    });
    return list;
  }, [filtered, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paged = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return sorted.slice(start, start + PAGE_SIZE);
  }, [sorted, currentPage]);

  function toggleSort(field: SortField) {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  }

  function handleExportCsv() {
    const headers = [
      "Name",
      "Company",
      "Email",
      "Phone",
      "Status",
      "Source",
      "Last Activity",
      "Campaign Eligibility",
      "Email Valid",
      "Duplicate Email",
    ];
    const lines = [
      headers.join(","),
      ...sorted.map((r) =>
        [
          escapeCsvCell(r.name),
          escapeCsvCell(r.companyName),
          escapeCsvCell(r.email),
          escapeCsvCell(r.phone),
          escapeCsvCell(r.status),
          escapeCsvCell(formatSource(r.source)),
          escapeCsvCell(r.lastActivityIso),
          escapeCsvCell(r.eligibilityLabel),
          r.emailValid ? "Yes" : "No",
          r.isDuplicateEmail ? "Yes" : "No",
        ].join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `getworld-outreach-leads-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${sorted.length} lead(s) to CSV.`);
  }

  async function handleCsvImport(file: File | null) {
    if (!file) return;
    setImporting(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/import/leads", { method: "POST", body: formData });
      const data = (await res.json()) as {
        ok?: boolean;
        imported?: number;
        skipped?: number;
        error?: string;
        errors?: string[];
      };
      if (!res.ok || !data.ok) {
        toast.error(data.error || "Could not import leads file.");
      } else {
        const extra = data.skipped ? ` (${data.skipped} skipped)` : "";
        toast.success(`Imported ${data.imported ?? 0} lead(s)${extra}.`);
        onRefresh();
      }
    } catch {
      toast.error("Failed to upload leads file.");
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const selectableOnPage = paged.filter((r) => r.emailValid && !r.optedOut).map((r) => r.key);
  const allPageSelected =
    selectableOnPage.length > 0 && selectableOnPage.every((k) => selectedKeys.includes(k));

  function toggleSelectPage() {
    if (allPageSelected) {
      setSelectedKeys((prev) => prev.filter((k) => !selectableOnPage.includes(k)));
    } else {
      setSelectedKeys((prev) => Array.from(new Set([...prev, ...selectableOnPage])));
    }
  }

  return (
    <div className="space-y-4">
      {/* Data Health Alerts Strip (Duplicate & Invalid Warnings) */}
      {(invalidCount > 0 || duplicateCount > 0) ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
              Data Hygiene Signals:
            </span>
            {invalidCount > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setEligibilityFilter(eligibilityFilter === "INVALID" ? "ALL" : "INVALID");
                  setPage(1);
                }}
                className="underline decoration-amber-400 underline-offset-2 hover:text-amber-950"
              >
                {invalidCount} invalid/test email(s) auto-excluded
              </button>
            ) : null}
            {duplicateCount > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setEligibilityFilter(eligibilityFilter === "DUPLICATES" ? "ALL" : "DUPLICATES");
                  setPage(1);
                }}
                className="underline decoration-amber-400 underline-offset-2 hover:text-amber-950"
              >
                {duplicateCount} duplicate email row(s) detected
              </button>
            ) : null}
          </div>
          {eligibilityFilter === "INVALID" || eligibilityFilter === "DUPLICATES" ? (
            <button
              type="button"
              onClick={() => {
                setEligibilityFilter("ALL");
                setPage(1);
              }}
              className="font-semibold text-amber-900 underline"
            >
              Show all
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Filter & Import/Export Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search name, company, email, phone..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={includeClients}
                onChange={(e) => {
                  setIncludeClients(e.target.checked);
                  setPage(1);
                }}
                className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
              />
              Include Clients
            </label>

            {canImportLeads ? (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.xlsx,.json"
                  className="hidden"
                  onChange={(e) => void handleCsvImport(e.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  Import CSV
                </button>
              </>
            ) : null}

            <button
              type="button"
              disabled={sorted.length === 0}
              onClick={handleExportCsv}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <select
            value={eligibilityFilter}
            onChange={(e) => {
              setEligibilityFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
          >
            <option value="ALL">All Eligibility ({scopedRows.length})</option>
            <option value="ELIGIBLE">Eligible for Campaign</option>
            <option value="CONTACTED">Already Contacted</option>
            <option value="REPLIED">Replied</option>
            <option value="SUPPRESSED">Unsubscribed / Suppressed</option>
            <option value="FAILED">Failed</option>
            <option value="INVALID">Invalid / Test Email ({invalidCount})</option>
            <option value="DUPLICATES">Duplicate Emails ({duplicateCount})</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
          >
            <option value="ALL">All Statuses</option>
            {statuses.map((st) => (
              <option key={st} value={st}>
                {formatSource(st)}
              </option>
            ))}
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => {
              setSourceFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
          >
            <option value="ALL">All Sources</option>
            {sources.map((src) => (
              <option key={src} value={src}>
                {formatSource(src)}
              </option>
            ))}
          </select>

          {(search || statusFilter !== "ALL" || sourceFilter !== "ALL" || eligibilityFilter !== "ALL") ? (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setStatusFilter("ALL");
                setSourceFilter("ALL");
                setEligibilityFilter("ALL");
                setPage(1);
              }}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Reset filters
            </button>
          ) : null}
        </div>
      </div>

      {/* Bulk Selection Bar */}
      {selectedKeys.length > 0 && canManage ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5">
          <span className="text-xs font-semibold text-indigo-950">
            {selectedKeys.length} eligible lead(s) selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {smtpConfigured ? (
              <button
                type="button"
                disabled={isPending}
                onClick={() => onBulkSend(selectedKeys)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Send Campaign to Selected
              </button>
            ) : null}
            <button
              type="button"
              disabled={isPending}
              onClick={() => {
                onBulkEligibility(selectedKeys, true);
                setSelectedKeys([]);
              }}
              className="inline-flex h-8 items-center rounded-lg border border-indigo-200 bg-white px-3 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
            >
              Queue for Automation
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={() => {
                onBulkEligibility(selectedKeys, false);
                setSelectedKeys([]);
              }}
              className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Pause
            </button>
            <button
              type="button"
              onClick={() => setSelectedKeys([])}
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Clear
            </button>
          </div>
        </div>
      ) : null}

      {/* Leads Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="w-10 px-3.5 py-3">
                  <input
                    type="checkbox"
                    aria-label="Select all eligible leads on page"
                    checked={allPageSelected}
                    onChange={toggleSelectPage}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                </th>
                <th className="px-3.5 py-3">
                  <button type="button" onClick={() => toggleSort("name")} className="inline-flex items-center gap-1 hover:text-slate-800">
                    Name <SortIcon active={sortField === "name"} dir={sortDir} />
                  </button>
                </th>
                <th className="px-3.5 py-3">
                  <button type="button" onClick={() => toggleSort("company")} className="inline-flex items-center gap-1 hover:text-slate-800">
                    Company <SortIcon active={sortField === "company"} dir={sortDir} />
                  </button>
                </th>
                <th className="px-3.5 py-3">Email</th>
                <th className="px-3.5 py-3">Phone</th>
                <th className="px-3.5 py-3">
                  <button type="button" onClick={() => toggleSort("status")} className="inline-flex items-center gap-1 hover:text-slate-800">
                    Status <SortIcon active={sortField === "status"} dir={sortDir} />
                  </button>
                </th>
                <th className="px-3.5 py-3">
                  <button type="button" onClick={() => toggleSort("source")} className="inline-flex items-center gap-1 hover:text-slate-800">
                    Source <SortIcon active={sortField === "source"} dir={sortDir} />
                  </button>
                </th>
                <th className="px-3.5 py-3">
                  <button type="button" onClick={() => toggleSort("lastActivity")} className="inline-flex items-center gap-1 hover:text-slate-800">
                    Last Activity <SortIcon active={sortField === "lastActivity"} dir={sortDir} />
                  </button>
                </th>
                <th className="px-3.5 py-3">
                  <button type="button" onClick={() => toggleSort("eligibility")} className="inline-flex items-center gap-1 hover:text-slate-800">
                    Eligibility <SortIcon active={sortField === "eligibility"} dir={sortDir} />
                  </button>
                </th>
                <th className="px-3.5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paged.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-6 py-12 text-center text-xs text-slate-500">
                    No leads match your filters. Try adjusting search or filters{canImportLeads ? ", or import a CSV file." : "."}
                  </td>
                </tr>
              ) : (
                paged.map((r) => {
                  const selectable = r.emailValid && !r.optedOut;
                  const checked = selectedKeys.includes(r.key);
                  return (
                    <tr key={r.key} className="transition hover:bg-slate-50/70">
                      <td className="px-3.5 py-3">
                        <input
                          type="checkbox"
                          disabled={!selectable}
                          checked={checked}
                          onChange={() =>
                            setSelectedKeys((prev) =>
                              prev.includes(r.key) ? prev.filter((k) => k !== r.key) : [...prev, r.key],
                            )
                          }
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600 disabled:opacity-35"
                        />
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-slate-900">{r.name}</span>
                          {r.kind === "client" ? (
                            <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-sky-200">
                              Client
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3.5 py-3 text-slate-700">{r.companyName || "—"}</td>
                      <td className="px-3.5 py-3">
                        <div className="font-medium text-slate-800">{r.email || "—"}</div>
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          {!r.emailValid && r.emailInvalidReason ? (
                            <span className="inline-flex items-center gap-1 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">
                              <AlertTriangle className="h-2.5 w-2.5" />
                              {r.emailInvalidReason}
                            </span>
                          ) : null}
                          {r.isDuplicateEmail ? (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                              <Copy className="h-2.5 w-2.5" />
                              Duplicate
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3 text-slate-600">{r.phone || "—"}</td>
                      <td className="px-3.5 py-3">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${leadStatusTone(r.status)}`}>
                          {formatSource(r.status)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3 text-slate-600">{formatSource(r.source)}</td>
                      <td className="whitespace-nowrap px-3.5 py-3 text-slate-500">{fmtDate(r.lastActivityIso)}</td>
                      <td className="px-3.5 py-3">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${eligibilityTone(r.eligibilityKey)}`}>
                          {r.eligibilityLabel}
                        </span>
                        {r.lastError ? (
                          <p className="mt-0.5 max-w-[160px] truncate text-[10px] text-rose-600" title={r.lastError}>
                            {r.lastError}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {selectable ? (
                            <button
                              type="button"
                              onClick={() => onComposeSingle(r.key)}
                              title="Compose single email to this contact"
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              <Mail className="h-3 w-3" />
                              Email
                            </button>
                          ) : null}
                          {canManage && !r.replied && !r.optedOut ? (
                            <button
                              type="button"
                              disabled={isPending}
                              title="Mark as Replied"
                              onClick={() => onQuickStatus({ kind: r.kind, id: r.id }, { replied: true })}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-teal-200 bg-teal-50 text-teal-700 hover:bg-teal-100"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                          {canManage && !r.optedOut ? (
                            <button
                              type="button"
                              disabled={isPending}
                              title="Add to Suppression / Unsubscribe"
                              onClick={() => onQuickStatus({ kind: r.kind, id: r.id }, { optedOut: true })}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
                            >
                              <Ban className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-xs text-slate-600">
          <span>
            Showing {(currentPage - 1) * PAGE_SIZE + (paged.length ? 1 : 0)}–
            {(currentPage - 1) * PAGE_SIZE + paged.length} of {sorted.length} record(s)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-2 font-semibold text-slate-700">
              {currentPage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
