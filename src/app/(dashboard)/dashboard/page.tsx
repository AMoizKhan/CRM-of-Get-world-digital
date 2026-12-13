import Link from "next/link";
import {
  ArrowUpRight,
  CheckCircle2,
  CheckSquare,
  Clock,
  DollarSign,
  FolderKanban,
  Layers,
  Ticket,
  UserCheck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import {
  MonthlyExpensesChart,
  MonthlyRevenueChart,
  RevenueVsExpensesChart,
  StatusPieChart,
} from "@/components/dashboard/charts";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate, todayIso } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { syncDeadlineNotifications } from "@/lib/notifications";
import { can, canAny } from "@/lib/permissions/access";
import { getDashboardData } from "@/lib/services/dashboard";
import { one } from "@/lib/utils";

const ranges = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "month", label: "Month" },
  { value: "year", label: "1Y" },
];

type CardTone = "blue" | "indigo" | "emerald" | "amber" | "rose" | "sky";

const toneStyles: Record<CardTone, { card: string; iconBox: string }> = {
  blue: {
    card: "border-blue-100/90 bg-gradient-to-br from-blue-50/85 via-white to-indigo-50/45",
    iconBox: "bg-blue-600 text-white shadow-sm shadow-blue-600/25",
  },
  indigo: {
    card: "border-indigo-100/90 bg-gradient-to-br from-indigo-50/85 via-white to-violet-50/45",
    iconBox: "bg-indigo-600 text-white shadow-sm shadow-indigo-600/25",
  },
  emerald: {
    card: "border-emerald-100/90 bg-gradient-to-br from-emerald-50/85 via-white to-teal-50/45",
    iconBox: "bg-emerald-500 text-white shadow-sm shadow-emerald-500/25",
  },
  amber: {
    card: "border-amber-100/90 bg-gradient-to-br from-amber-50/85 via-white to-orange-50/45",
    iconBox: "bg-amber-500 text-white shadow-sm shadow-amber-500/25",
  },
  rose: {
    card: "border-rose-100/90 bg-gradient-to-br from-rose-50/85 via-white to-pink-50/45",
    iconBox: "bg-rose-500 text-white shadow-sm shadow-rose-500/25",
  },
  sky: {
    card: "border-sky-100/90 bg-gradient-to-br from-sky-50/85 via-white to-blue-50/45",
    iconBox: "bg-sky-500 text-white shadow-sm shadow-sky-500/25",
  },
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  try {
    await syncDeadlineNotifications(user.id);
  } catch {
    /* ignore */
  }
  const params = await searchParams;
  const range = one(params.range) || "30d";
  const from = one(params.from) || "";
  const to = one(params.to) || "";
  const data = await getDashboardData(user, range, from, to);
  const firstName = user.name.trim().split(/\s+/)[0] || user.name;
  const canClients = can(user, "clients.read");
  const canProjects = canAny(user, ["projects.read", "projects.read.assigned"]);
  const canTickets = canAny(user, ["tickets.read", "tickets.read.assigned"]);
  const canTasks = canAny(user, ["tasks.read", "tasks.read.assigned"]);
  const canPayments = can(user, "payments.read");
  const canExpenses = can(user, "expenses.read");
  const canActivity = can(user, "activity.read");
  const hasAnyCard = canClients || canProjects || canTickets || canTasks || canPayments || canExpenses;

  return (
    <div>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Welcome back, {firstName}
          </h1>
          <p className="mt-1 text-sm text-muted">
            Here&apos;s what&apos;s happening with your business · {data.range.label}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-border bg-white p-1 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            {ranges.map((item) => (
              <Link
                key={item.value}
                href={`/dashboard?range=${item.value}`}
                prefetch={false}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  range === item.value
                    ? "bg-primary text-white shadow-sm"
                    : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </div>
          <form className="flex flex-wrap items-center gap-2" action="/dashboard" method="get">
            <input type="hidden" name="range" value="custom" />
            <input
              type="date"
              name="from"
              defaultValue={from || todayIso()}
              className="h-9 rounded-xl border border-border bg-white px-2.5 text-xs text-slate-700"
            />
            <input
              type="date"
              name="to"
              defaultValue={to || todayIso()}
              className="h-9 rounded-xl border border-border bg-white px-2.5 text-xs text-slate-700"
            />
            <button className="h-9 rounded-xl border border-border bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-primary/40 hover:bg-primary-soft hover:text-primary">
              Apply
            </button>
          </form>
        </div>
      </div>

      {hasAnyCard ? (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {canClients ? (
            <>
              <StatCard label="Total Clients" value={String(data.cards.totalClients)} icon={Users} tone="blue" href="/dashboard/clients" />
              <StatCard label="Active Clients" value={String(data.cards.activeClients)} icon={UserCheck} tone="sky" href="/dashboard/clients?status=ACTIVE" />
            </>
          ) : null}
          {canProjects ? (
            <>
              <StatCard label="Active Projects" value={String(data.cards.activeProjects)} icon={FolderKanban} tone="indigo" href="/dashboard/projects?status=IN_PROGRESS" />
              <StatCard label="Completed Projects" value={String(data.cards.completedProjects)} icon={CheckCircle2} tone="emerald" href="/dashboard/projects?status=COMPLETED" />
              <StatCard label="Total Projects" value={String(data.cards.totalProjects)} icon={Layers} tone="blue" href="/dashboard/projects" />
            </>
          ) : null}
          {canPayments ? (
            <>
              <StatCard label="Total Revenue" value={formatMoney(data.cards.totalRevenue)} icon={DollarSign} tone="amber" href="/dashboard/payments?status=COMPLETED" />
              <StatCard label="Pending Payments" value={formatMoney(data.cards.pendingPayments)} icon={Clock} tone="indigo" href="/dashboard/payments?status=PENDING" />
            </>
          ) : null}
          {canExpenses ? (
            <StatCard label="Expenses" value={formatMoney(data.cards.totalExpenses)} icon={Wallet} tone="rose" href="/dashboard/expenses" />
          ) : null}
          {canTickets ? (
            <StatCard label="Open Tickets" value={String(data.cards.openTickets)} icon={Ticket} tone="amber" href="/dashboard/tickets?status=OPEN" />
          ) : null}
          {canTasks ? (
            <StatCard label="Pending Tasks" value={String(data.cards.pendingTasks)} icon={CheckSquare} tone="sky" href="/dashboard/tasks?status=TODO" />
          ) : null}
        </div>
      ) : (
        <div className="mb-6 rounded-2xl border border-border bg-white p-6 text-sm text-muted shadow-sm">
          Use the sidebar to open the modules assigned to your role.
        </div>
      )}

      {data.financial ? (
        <div className="mb-6 grid gap-4 lg:grid-cols-2">
          <MonthlyRevenueChart data={data.charts.monthlyRevenue} />
          <MonthlyExpensesChart data={data.charts.monthlyExpenses} />
          <div className="lg:col-span-2">
            <RevenueVsExpensesChart data={data.charts.revenueVsExpenses} />
          </div>
        </div>
      ) : null}

      {canProjects || canTickets ? (
        <div className="mb-6 grid gap-4 lg:grid-cols-2">
          {canProjects ? <StatusPieChart title="Project status" data={data.charts.projectStatus} /> : null}
          {canTickets ? <StatusPieChart title="Ticket status" data={data.charts.ticketStatus} /> : null}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {canProjects ? (
          <Section
            title="Recent projects"
            viewAllHref="/dashboard/projects"
            rows={data.sections.recentProjects.map((p) => ({
              href: `/dashboard/projects/${p.id}`,
              title: `${p.code} · ${p.name}`,
              status: p.status,
            }))}
          />
        ) : null}
        {canTickets ? (
          <Section
            title="Recent tickets"
            viewAllHref="/dashboard/tickets"
            rows={data.sections.recentTickets.map((t) => ({
              href: `/dashboard/tickets/${t.id}`,
              title: `${t.number} · ${t.subject}`,
              status: t.status,
            }))}
          />
        ) : null}
        {canTasks ? (
          <Section
            title="Upcoming deadlines"
            viewAllHref="/dashboard/tasks"
            rows={data.sections.upcomingDeadlines.map((t) => ({
              href: `/dashboard/tasks/${t.id}`,
              title: t.title,
              meta: formatDate(t.deadline),
            }))}
          />
        ) : null}
        {canPayments ? (
          <Section
            title="Recent payments"
            viewAllHref="/dashboard/payments"
            rows={data.sections.recentPayments.map((p) => ({
              href: `/dashboard/payments/${p.id}`,
              title: p.reference,
              meta: formatMoney(p.amount),
            }))}
          />
        ) : null}
        {canTasks ? (
          <Section
            title="Tasks assigned to me"
            viewAllHref="/dashboard/tasks?scope=mine"
            rows={data.sections.myTasks.map((t) => ({
              href: `/dashboard/tasks/${t.id}`,
              title: t.title,
              status: t.status,
            }))}
          />
        ) : null}
        {canActivity && data.sections.recentActivities.length ? (
          <section className="rounded-2xl border border-border bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_6px_20px_-8px_rgba(15,23,42,0.05)] lg:col-span-2">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Recent activity</h2>
              <Link
                href="/dashboard/activity-logs"
                prefetch={false}
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
              >
                View all
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <ul className="divide-y divide-border/80 text-sm">
              {data.sections.recentActivities.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-4 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="h-2 w-2 rounded-full bg-indigo-500" />
                    <span className="text-slate-700">
                      <span className="font-medium text-slate-900">{item.action.replaceAll(".", " ")}</span>
                      {item.user ? <span className="text-muted"> · {item.user.name}</span> : ""}
                    </span>
                  </div>
                  <span className="shrink-0 text-xs text-muted">{formatDate(item.createdAt)}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  icon: Icon,
  tone,
  href,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  tone: CardTone;
  href: string;
}) {
  const style = toneStyles[tone];
  return (
    <Link
      href={href}
      prefetch={false}
      className={`group block rounded-2xl border p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_6px_20px_-10px_rgba(15,23,42,0.06)] transition hover:-translate-y-0.5 hover:shadow-md ${style.card}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1 text-xs font-medium text-slate-600 group-hover:text-primary">
            <span>{label}</span>
            <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition group-hover:opacity-100" />
          </p>
          <p className="mt-1.5 truncate text-2xl font-bold tracking-tight text-slate-900">{value}</p>
        </div>
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${style.iconBox}`}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </Link>
  );
}

function Section({
  title,
  viewAllHref,
  rows,
}: {
  title: string;
  viewAllHref: string;
  rows: { href: string; title: string; meta?: string; status?: string }[];
}) {
  return (
    <section className="rounded-2xl border border-border bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_6px_20px_-8px_rgba(15,23,42,0.05)]">
      <div className="mb-3.5 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        <Link
          href={viewAllHref}
          prefetch={false}
          className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
        >
          View all
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      {rows.length === 0 ? <p className="py-4 text-sm text-muted">Nothing here yet.</p> : null}
      <ul className="divide-y divide-border/80">
        {rows.map((row) => (
          <li key={row.href} className="flex items-center justify-between gap-3 py-2.5 text-sm">
            <Link href={row.href} prefetch={false} className="truncate font-medium text-slate-800 transition hover:text-primary">
              {row.title}
            </Link>
            {row.status ? (
              <StatusBadge status={row.status} />
            ) : (
              <span className="shrink-0 text-xs font-medium text-muted">{row.meta?.replaceAll("_", " ")}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
