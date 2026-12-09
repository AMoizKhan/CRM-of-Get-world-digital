import Link from "next/link";
import { ReactNode } from "react";
import { Search } from "lucide-react";
import { pageCount } from "@/lib/utils";

export function Filters({
  q,
  status,
  statuses,
  extra,
}: {
  q?: string;
  status?: string;
  statuses?: { value: string; label: string }[];
  extra?: ReactNode;
}) {
  return (
    <form className="mb-4 flex flex-col gap-3 rounded-2xl border border-border bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:flex-row sm:items-center">
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          name="q"
          defaultValue={q}
          placeholder="Search..."
          className="h-10 w-full rounded-xl border border-border bg-slate-50/60 pr-3 pl-10 text-sm text-foreground placeholder:text-slate-400 focus:bg-white"
        />
      </div>
      {statuses ? (
        <select
          name="status"
          defaultValue={status || ""}
          className="h-10 rounded-xl border border-border bg-white px-3.5 text-sm text-slate-700"
        >
          <option value="">All statuses</option>
          {statuses.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      ) : null}
      {extra}
      <button className="h-10 rounded-xl bg-primary px-5 text-sm font-medium text-white transition">Apply</button>
    </form>
  );
}

export function Pagination({ page, total, pageSize, query }: { page: number; total: number; pageSize: number; query: string }) {
  const pages = pageCount(total, pageSize);
  if (pages <= 1) return null;
  const params = new URLSearchParams(query);
  const href = (next: number) => {
    const copy = new URLSearchParams(params);
    copy.set("page", String(next));
    return `?${copy.toString()}`;
  };
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-muted">
      <span>
        Page <strong className="font-semibold text-foreground">{page}</strong> of {pages}
      </span>
      <div className="flex gap-2">
        {page > 1 ? (
          <Link
            href={href(page - 1)}
            className="rounded-xl border border-border bg-white px-3.5 py-2 font-medium text-slate-700 transition hover:border-primary/40 hover:bg-primary-soft hover:text-primary"
          >
            Previous
          </Link>
        ) : null}
        {page < pages ? (
          <Link
            href={href(page + 1)}
            className="rounded-xl border border-border bg-white px-3.5 py-2 font-medium text-slate-700 transition hover:border-primary/40 hover:bg-primary-soft hover:text-primary"
          >
            Next
          </Link>
        ) : null}
      </div>
    </div>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-white px-6 py-14 text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      <p className="mt-1 text-sm text-muted">{body}</p>
    </div>
  );
}

export function Forbidden() {
  return (
    <div className="rounded-2xl border border-border bg-white p-8 shadow-sm">
      <h1 className="text-xl font-semibold text-foreground">You do not have access</h1>
      <p className="mt-2 text-sm text-muted">
        Your role does not include permission for this page. Ask a Super Admin if you need it.
      </p>
    </div>
  );
}
