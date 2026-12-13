import Link from "next/link";
import { ArrowLeft, ShieldAlert } from "lucide-react";

export function ForbiddenPage({
  title = "Access Denied",
  message = "You do not have permission to access this page or module. Only modules enabled by your Super Admin are available to your account.",
}: {
  title?: string;
  message?: string;
}) {
  return (
    <div className="flex min-h-[72vh] items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-white shadow-[0_18px_48px_-18px_rgba(15,23,42,0.18)]">
        <div className="sidebar-surface flex items-center justify-between gap-4 px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-14 shrink-0 items-center justify-center rounded-xl bg-white/[0.08] ring-1 ring-white/15">
              <img
                src="/logo.png?v=3"
                alt="GetWorld Digital"
                className="h-9 w-12 object-contain drop-shadow-[0_2px_10px_rgba(59,130,246,0.4)]"
              />
            </div>
            <div className="leading-tight">
              <p className="text-[15px] font-bold tracking-tight text-white">
                GetWorld <span className="text-sky-400">Digital</span>
              </p>
              <p className="text-[11px] font-medium text-slate-400">CRM Access Control</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-3 py-1 text-xs font-semibold text-rose-300 ring-1 ring-inset ring-rose-400/30">
            403 Forbidden
          </span>
        </div>

        <div className="px-7 py-8 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-200/80">
            <ShieldAlert className="h-8 w-8" />
          </div>
          <p className="text-4xl font-extrabold tracking-tight text-slate-900">403</p>
          <h1 className="mt-2 text-xl font-bold text-slate-900">{title}</h1>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">{message}</p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-white transition"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Dashboard
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
