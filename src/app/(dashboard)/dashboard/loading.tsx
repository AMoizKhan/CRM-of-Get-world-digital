export default function DashboardLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-48 rounded-lg bg-slate-200/80" />
          <div className="h-4 w-72 rounded-md bg-slate-200/60" />
        </div>
        <div className="h-10 w-36 rounded-xl bg-slate-200/80" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div
            key={index}
            className="h-28 rounded-2xl border border-border bg-white p-4 shadow-sm"
          >
            <div className="h-3.5 w-24 rounded bg-slate-200/80" />
            <div className="mt-3 h-7 w-20 rounded bg-slate-200" />
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-border bg-white p-5 shadow-sm">
        <div className="mb-4 h-10 w-full max-w-sm rounded-xl bg-slate-100" />
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="h-11 w-full rounded-xl bg-slate-100/90" />
          ))}
        </div>
      </div>
    </div>
  );
}
