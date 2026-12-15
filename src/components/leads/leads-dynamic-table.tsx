"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { archiveLeadAction } from "@/actions/leads";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { DataTable } from "@/components/layout/data-table";
import { EmptyState } from "@/components/layout/list-controls";
import { StatusBadge } from "@/components/ui/badge";

export interface DynamicLeadItem {
  id: string;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  source: string;
  status: string;
  estimatedBudgetFormatted: string | null;
  nextFollowUpFormatted: string;
  notes: string | null;
}

const LEAD_STATUSES = [
  { value: "NEW", label: "New" },
  { value: "CONTACTED", label: "Contacted" },
  { value: "QUALIFIED", label: "Qualified" },
  { value: "PROPOSAL_SENT", label: "Proposal sent" },
  { value: "NEGOTIATION", label: "Negotiation" },
  { value: "WON", label: "Won" },
  { value: "LOST", label: "Lost" },
];

export function LeadsDynamicTable({
  leads,
  initialQuery,
  initialStatus,
  canUpdate,
  canDelete,
}: {
  leads: DynamicLeadItem[];
  initialQuery: string;
  initialStatus: string;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const [search, setSearch] = useState(initialQuery);
  const [status, setStatus] = useState(initialStatus);
  const [source, setSource] = useState("");
  const [pageSize, setPageSize] = useState<number>(50);
  const [page, setPage] = useState(1);

  const sources = useMemo(
    () => Array.from(new Set(leads.map((l) => l.source))).sort(),
    [leads],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((lead) => {
      if (status && lead.status !== status) return false;
      if (source && lead.source !== source) return false;
      if (!q) return true;
      return (
        lead.name.toLowerCase().includes(q) ||
        (lead.company || "").toLowerCase().includes(q) ||
        (lead.email || "").toLowerCase().includes(q) ||
        (lead.phone || "").toLowerCase().includes(q) ||
        lead.source.toLowerCase().includes(q) ||
        (lead.notes || "").toLowerCase().includes(q)
      );
    });
  }, [leads, search, status, source]);

  const showAll = pageSize === 0;
  const totalPages = showAll ? 1 : Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const visible = useMemo(() => {
    if (showAll) return filtered;
    const start = (currentPage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, showAll, currentPage, pageSize]);

  return (
    <div className="space-y-4">
      {/* Dynamic Live Search & Filters Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-white p-3.5 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 lg:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search leads dynamically by name, company, email, phone..."
            className="h-10 w-full rounded-lg border border-border bg-slate-50 pl-9 pr-8 text-sm text-slate-900 focus:border-primary focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          {search ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearch("");
                setPage(1);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-lg border border-border bg-white px-3 text-sm text-slate-700"
          >
            <option value="">All statuses</option>
            {LEAD_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by source"
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-lg border border-border bg-white px-3 text-sm text-slate-700"
          >
            <option value="">All sources</option>
            {sources.map((src) => (
              <option key={src} value={src}>
                {src.replaceAll("_", " ")}
              </option>
            ))}
          </select>

          <select
            aria-label="Rows per page"
            value={String(pageSize)}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="h-10 rounded-lg border border-border bg-white px-3 text-sm text-slate-700"
          >
            <option value="25">25 / page</option>
            <option value="50">50 / page</option>
            <option value="100">100 / page</option>
            <option value="0">Show All ({leads.length})</option>
          </select>

          <span className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700">
            {filtered.length === leads.length
              ? `${leads.length} leads`
              : `${filtered.length} of ${leads.length} leads`}
          </span>
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          title={leads.length === 0 ? "No leads yet" : "No matching leads"}
          body={
            leads.length === 0
              ? "Add a lead, import a file, or click Refresh from Sheet to pull leads from Google Sheets."
              : "Try a different search term or clear your active filters."
          }
        />
      ) : (
        <DataTable columns={["Name", "Company", "Email", "Phone", "Source", "Budget", "Follow-up", "Status", ""]}>
          {visible.map((lead) => (
            <tr key={lead.id}>
              <td className="px-4 py-3 font-medium">{lead.name}</td>
              <td className="px-4 py-3">{lead.company || "—"}</td>
              <td className="px-4 py-3">{lead.email || "—"}</td>
              <td className="px-4 py-3 whitespace-nowrap">{lead.phone || "—"}</td>
              <td className="px-4 py-3">{lead.source.replaceAll("_", " ")}</td>
              <td className="px-4 py-3">{lead.estimatedBudgetFormatted || "—"}</td>
              <td className="px-4 py-3">{lead.nextFollowUpFormatted}</td>
              <td className="px-4 py-3">
                <StatusBadge status={lead.status} />
              </td>
              <td className="px-4 py-3 text-right whitespace-nowrap">
                <Link href={`/dashboard/leads/${lead.id}`} className="mr-3 text-primary">
                  View
                </Link>
                {canUpdate ? (
                  <Link href={`/dashboard/leads/${lead.id}/edit`} className="mr-3 text-primary">
                    Edit
                  </Link>
                ) : null}
                {canDelete ? (
                  <ConfirmButton
                    label="Delete"
                    confirm={`Delete lead "${lead.name}"? This removes the lead from active lists and Google Sheets.`}
                    action={archiveLeadAction.bind(null, lead.id)}
                  />
                ) : null}
              </td>
            </tr>
          ))}
        </DataTable>
      )}

      {!showAll && filtered.length > pageSize ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-white px-4 py-3 text-xs text-slate-600">
          <span>
            Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filtered.length)} of{" "}
            {filtered.length} lead(s)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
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
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
