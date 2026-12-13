import Link from "next/link";
import { Clock, DollarSign, TrendingUp, Wallet, type LucideIcon } from "lucide-react";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { canAny } from "@/lib/permissions/access";
import { getReports } from "@/lib/services/reports";
import { one } from "@/lib/utils";

const ranges = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "month", label: "This month" },
  { value: "year", label: "This year" },
];

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  if (!canAny(user, ["reports.read", "reports.financial"])) return <Forbidden />;
  const params = await searchParams;
  const range = one(params.range) || "30d";
  const from = one(params.from) || "";
  const to = one(params.to) || "";
  const data = await getReports(user, range, from, to);
  const exportQuery = new URLSearchParams({ range });
  if (from) exportQuery.set("from", from);
  if (to) exportQuery.set("to", to);

  return (
    <div>
      <PageHeader
        title="Reports & Analytics"
        description={`Business performance overview · ${data.range.label}`}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Reports" }]}
        action={
          <a
            href={`/api/reports/export?${exportQuery.toString()}`}
            className="inline-flex h-10 items-center rounded-xl border border-border bg-white px-4 text-sm font-medium text-slate-700 shadow-sm transition hover:border-primary/40 hover:bg-primary-soft hover:text-primary"
          >
            Export CSV
          </a>
        }
      />
      <div className="mb-5 inline-flex flex-wrap gap-1 rounded-xl border border-border bg-white p-1 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {ranges.map((item) => (
          <Link
            key={item.value}
            href={`/dashboard/reports?range=${item.value}`}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              range === item.value
                ? "bg-primary text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            }`}
          >
            {item.label}
          </Link>
        ))}
      </div>
      {data.financial ? (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric
            label="Revenue"
            value={data.formatMoney(data.revenue)}
            icon={DollarSign}
            cardClass="border-blue-100/90 bg-gradient-to-br from-blue-50/85 via-white to-indigo-50/45"
            iconClass="bg-blue-600 text-white"
          />
          <Metric
            label="Expenses"
            value={data.formatMoney(data.expenses)}
            icon={Wallet}
            cardClass="border-rose-100/90 bg-gradient-to-br from-rose-50/85 via-white to-pink-50/45"
            iconClass="bg-rose-500 text-white"
          />
          <Metric
            label="Profit"
            value={data.formatMoney(data.profit)}
            icon={TrendingUp}
            cardClass="border-emerald-100/90 bg-gradient-to-br from-emerald-50/85 via-white to-teal-50/45"
            iconClass="bg-emerald-500 text-white"
          />
          <Metric
            label="Outstanding"
            value={data.formatMoney(data.outstanding)}
            icon={Clock}
            cardClass="border-amber-100/90 bg-gradient-to-br from-amber-50/85 via-white to-orange-50/45"
            iconClass="bg-amber-500 text-white"
          />
        </div>
      ) : (
        <p className="mb-4 text-sm text-muted">Financial figures require reports.financial or payments.read.</p>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <Breakdown title="Projects" rows={data.projectStatuses} />
        <Breakdown title="Tickets" rows={data.ticketStatuses} />
        <Breakdown title="Team tasks" rows={data.teamTasks} />
      </div>
    </div>
  );
}

function Metric({
  label,
  value,
  icon: Icon,
  cardClass,
  iconClass,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  cardClass: string;
  iconClass: string;
}) {
  return (
    <section className={`rounded-2xl border p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${cardClass}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-600">{label}</p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">{value}</p>
        </div>
        <div className={`flex h-10 w-10 items-center justify-center rounded-xl shadow-sm ${iconClass}`}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </section>
  );
}

function Breakdown({ title, rows }: { title: string; rows: { status: string; count: number }[] }) {
  return (
    <section className="rounded-2xl border border-border bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_6px_20px_-8px_rgba(15,23,42,0.05)]">
      <h2 className="mb-4 text-sm font-semibold text-slate-900">{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-muted">No data in this range.</p> : null}
      <ul className="space-y-2.5">
        {rows.map((row) => (
          <li key={row.status} className="flex items-center justify-between text-sm">
            <StatusBadge status={row.status} />
            <span className="font-semibold text-slate-900">{row.count}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
