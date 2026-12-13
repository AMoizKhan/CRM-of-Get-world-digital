"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { CheckCircle2, Download, FileSpreadsheet, Upload, X } from "lucide-react";
import { toast } from "@/components/ui/toaster";

type ImportResult = {
  ok: boolean;
  total?: number;
  imported?: number;
  failed?: number;
  errors?: { row: number; error: string }[];
  error?: string;
};

export function ImportButton({ module, label }: { module: string; label: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  async function handleImport(event: React.FormEvent) {
    event.preventDefault();
    if (!file) {
      toast.error("Choose a JSON, Excel (.xlsx), or CSV file first.");
      return;
    }

    setUploading(true);
    setResult(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch(`/api/import/${module}`, {
        method: "POST",
        body: formData,
        credentials: "same-origin",
      });
      const data = (await response.json()) as ImportResult;
      setResult(data);

      if (!response.ok || !data.ok) {
        toast.error(data.error || "Import failed.");
        return;
      }

      if ((data.imported ?? 0) > 0) {
        toast.success(`Imported ${data.imported} ${label.toLowerCase()} record${data.imported === 1 ? "" : "s"}.`);
        router.refresh();
      } else {
        toast.error("No rows were imported. Check the row errors below.");
      }
    } catch {
      toast.error("Import request failed. Please try again.");
    } finally {
      setUploading(false);
    }
  }

  function closeModal() {
    setOpen(false);
    setFile(null);
    setResult(null);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-white px-3.5 text-sm font-medium text-slate-700 transition hover:border-primary/40 hover:bg-primary-soft hover:text-primary"
      >
        <Upload className="h-4 w-4" />
        Import JSON / Excel
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-border bg-slate-50 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="h-5 w-5 text-primary" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Import {label}</h2>
                  <p className="text-xs text-muted">Upload a `.xlsx` (Excel), `.json`, or `.csv` file</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close import dialog"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleImport} className="space-y-4 p-5">
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-slate-50/70 p-3 text-xs">
                <span className="font-medium text-slate-600">Need a template?</span>
                <a
                  href={`/api/import/${module}?format=xlsx`}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-white px-2.5 py-1 font-medium text-primary hover:bg-primary-soft"
                >
                  <Download className="h-3.5 w-3.5" />
                  Excel (.xlsx)
                </a>
                <a
                  href={`/api/import/${module}?format=json`}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-white px-2.5 py-1 font-medium text-primary hover:bg-primary-soft"
                >
                  <Download className="h-3.5 w-3.5" />
                  JSON (.json)
                </a>
              </div>

              <div
                onClick={() => inputRef.current?.click()}
                className="cursor-pointer rounded-xl border-2 border-dashed border-border bg-slate-50/40 px-4 py-8 text-center transition hover:border-primary/50 hover:bg-primary-soft/30"
              >
                <Upload className="mx-auto mb-2 h-7 w-7 text-primary/80" />
                <p className="text-sm font-medium text-slate-800">
                  {file ? file.name : "Click to select a JSON, Excel (.xlsx), or CSV file"}
                </p>
                <p className="mt-1 text-xs text-muted">Up to 500 rows per file · Max 10 MB</p>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".json,.xlsx,.csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                  className="hidden"
                  onChange={(e) => {
                    setFile(e.target.files?.[0] ?? null);
                    setResult(null);
                  }}
                />
              </div>

              {result ? (
                <div
                  className={`rounded-xl border p-3.5 text-xs ${
                    result.ok && (result.failed ?? 0) === 0
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : result.ok
                        ? "border-amber-200 bg-amber-50 text-amber-900"
                        : "border-rose-200 bg-rose-50 text-rose-800"
                  }`}
                >
                  {result.ok ? (
                    <div className="flex items-center gap-2 font-semibold">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>
                        Imported {result.imported} of {result.total} row{result.total === 1 ? "" : "s"}
                        {(result.failed ?? 0) > 0 ? ` (${result.failed} skipped)` : ""}
                      </span>
                    </div>
                  ) : (
                    <p className="font-semibold">{result.error || "Import failed."}</p>
                  )}

                  {result.errors && result.errors.length > 0 ? (
                    <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto border-t border-current/15 pt-2">
                      {result.errors.map((err, i) => (
                        <li key={`${err.row}-${i}`}>
                          <strong>Row {err.row}:</strong> {err.error}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeModal}
                  className="h-10 rounded-xl border border-border bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={!file || uploading}
                  className="h-10 rounded-xl bg-primary px-5 text-sm font-medium text-white disabled:opacity-60"
                >
                  {uploading ? "Importing..." : `Import ${label}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
