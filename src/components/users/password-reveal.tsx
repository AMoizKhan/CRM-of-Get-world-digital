"use client";

import { useState } from "react";
import { Check, Copy, Eye, EyeOff } from "lucide-react";

export function PasswordReveal({ value }: { value: string | null | undefined }) {
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);

  const clean = (value || "").trim();
  if (!clean) {
    return <span className="text-xs text-muted">Not recorded yet</span>;
  }

  const isPendingInvite = clean.toLowerCase().startsWith("pending");
  if (isPendingInvite) {
    return (
      <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
        {clean}
      </span>
    );
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(clean);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* ignore clipboard denial */
    }
  }

  return (
    <div className="inline-flex items-center gap-1.5">
      <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-800">
        {visible ? clean : "••••••••"}
      </code>
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Hide password" : "Show password"}
        title={visible ? "Hide password" : "Show password"}
        className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-800"
      >
        {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
      </button>
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label="Copy password"
        title="Copy password"
        className="inline-flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-800"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}
