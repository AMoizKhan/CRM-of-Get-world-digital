"use client";

import { useEffect, useState } from "react";
import { Download, ExternalLink, Eye, FileCheck2, X } from "lucide-react";
import { toast } from "@/components/ui/toaster";

export function PdfPreviewActions({
  previewUrl,
  downloadUrl,
  label = "PDF",
  modalTitle = "Document Preview",
  variant = "secondary",
}: {
  previewUrl: string;
  downloadUrl: string;
  label?: string;
  modalTitle?: string;
  variant?: "primary" | "secondary";
}) {
  const [open, setOpen] = useState(false);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let revoked = false;
    let createdUrl: string | null = null;

    async function load() {
      setLoading(true);
      try {
        const response = await fetch(previewUrl, { credentials: "same-origin" });
        if (!response.ok) {
          throw new Error("Could not load PDF preview.");
        }
        const blob = await response.blob();
        createdUrl = URL.createObjectURL(blob);
        if (!revoked) setBlobUrl(createdUrl);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not load PDF preview.");
        setOpen(false);
      } finally {
        if (!revoked) setLoading(false);
      }
    }

    load();
    return () => {
      revoked = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
      setBlobUrl(null);
    };
  }, [open, previewUrl]);

  const btnBase =
    variant === "primary"
      ? "inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-white transition"
      : "inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-white px-3.5 text-sm font-medium text-slate-700 transition hover:border-primary/40 hover:bg-primary-soft hover:text-primary";

  return (
    <>
      <div className="inline-flex items-center gap-2">
        <button type="button" onClick={() => setOpen(true)} className={btnBase}>
          <Eye className="h-4 w-4" />
          Preview {label}
        </button>
        <a
          href={downloadUrl}
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-white px-3.5 text-sm font-medium text-slate-700 transition hover:border-primary/40 hover:bg-primary-soft hover:text-primary"
        >
          <Download className="h-4 w-4" />
          Download
        </a>
      </div>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]">
          <div className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-border bg-slate-50 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <FileCheck2 className="h-5 w-5 text-primary" />
                <h2 className="text-sm font-semibold text-slate-900">{modalTitle}</h2>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  New tab
                </a>
                <a
                  href={downloadUrl}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-medium text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download PDF
                </a>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close preview"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="relative flex-1 bg-slate-100">
              {loading ? (
                <div className="flex h-full items-center justify-center text-sm text-muted">
                  Generating professional PDF preview...
                </div>
              ) : blobUrl ? (
                <iframe src={blobUrl} title={modalTitle} className="h-full w-full border-0" />
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
