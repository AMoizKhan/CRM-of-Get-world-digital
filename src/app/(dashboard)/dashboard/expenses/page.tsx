import Link from "next/link";
import { archiveExpenseAction } from "@/actions/expenses";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { DataTable } from "@/components/layout/data-table";
import { ImportButton } from "@/components/layout/import-button";
import { EmptyState, Filters, Forbidden, Pagination } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { labelize } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/access";
import { listExpenses } from "@/lib/services/expenses";
import { companySettings } from "@/lib/services/options";
import { one, parsePage } from "@/lib/utils";

const statuses = [
  { value: "ACTIVE", label: "Active" },
  { value: "ARCHIVED", label: "Archived" },
];

const categories = [
  ["SOFTWARE", "Software"],
  ["HOSTING", "Hosting"],
  ["MARKETING", "Marketing"],
  ["SALARIES", "Salaries"],
  ["OFFICE", "Office"],
  ["HARDWARE", "Hardware"],
  ["OTHER", "Other"],
] as const;

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  if (!can(user, "expenses.read")) return <Forbidden />;
  const params = await searchParams;
  const q = one(params.q) || "";
  const status = one(params.status) || "";
  const category = one(params.category) || "";
  const from = one(params.from) || "";
  const to = one(params.to) || "";
  const { page, pageSize, skip } = parsePage(one(params.page));
  const [{ items, total }, settings] = await Promise.all([
    listExpenses(user, { q, status, category, from, to, skip, pageSize }),
    companySettings(),
  ]);
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (status) query.set("status", status);
  if (category) query.set("category", category);
  if (from) query.set("from", from);
  if (to) query.set("to", to);

  return (
    <div>
      <PageHeader
        title="Expenses"
        description="Company spending, with optional receipts."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Expenses" }]}
        action={
          can(user, "expenses.create") ? (
            <div className="flex flex-wrap items-center gap-2">
              <ImportButton module="expenses" label="Expenses" />
              <Link href="/dashboard/expenses/new" className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Add expense
              </Link>
            </div>
          ) : null
        }
      />
      <Filters
        q={q}
        status={status}
        statuses={statuses}
        extra={
          <>
            <select name="category" defaultValue={category} aria-label="Category" className="h-10 rounded-lg border border-border bg-white px-3 text-sm">
              <option value="">All categories</option>
              {categories.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <input type="date" name="from" defaultValue={from} aria-label="From date" className="h-10 rounded-lg border border-border bg-white px-3 text-sm" />
            <input type="date" name="to" defaultValue={to} aria-label="To date" className="h-10 rounded-lg border border-border bg-white px-3 text-sm" />
          </>
        }
      />
      <div className="mb-3 text-right">
        <a href="/api/expenses/export" className="text-sm font-medium text-primary hover:underline">
          Export CSV
        </a>
      </div>
      {items.length === 0 ? (
        <EmptyState title="No expenses yet" body="Add an expense to track software, hosting, and other costs." />
      ) : (
        <DataTable columns={["Title", "Category", "Amount", "Date", "Method", "Status", ""]}>
          {items.map((expense) => (
            <tr key={expense.id}>
              <td className="px-4 py-3 font-medium">{expense.title}</td>
              <td className="px-4 py-3">{labelize(expense.category)}</td>
              <td className="px-4 py-3">{formatMoney(expense.amount, settings.currency)}</td>
              <td className="px-4 py-3">{formatDate(expense.date)}</td>
              <td className="px-4 py-3">{labelize(expense.method)}</td>
              <td className="px-4 py-3">
                <StatusBadge status={expense.archivedAt ? "ARCHIVED" : "ACTIVE"} />
              </td>
              <td className="px-4 py-3 text-right whitespace-nowrap">
                <Link href={`/dashboard/expenses/${expense.id}`} className="mr-3 text-primary">
                  View
                </Link>
                {can(user, "expenses.update") && !expense.archivedAt ? (
                  <Link href={`/dashboard/expenses/${expense.id}/edit`} className="mr-3 text-primary">
                    Edit
                  </Link>
                ) : null}
                {can(user, "expenses.delete") && !expense.archivedAt ? (
                  <ConfirmButton
                    label="Delete"
                    confirm={`Delete expense "${expense.title}"?`}
                    action={archiveExpenseAction.bind(null, expense.id)}
                  />
                ) : null}
              </td>
            </tr>
          ))}
        </DataTable>
      )}
      <Pagination page={page} total={total} pageSize={pageSize} query={query.toString()} />
    </div>
  );
}
