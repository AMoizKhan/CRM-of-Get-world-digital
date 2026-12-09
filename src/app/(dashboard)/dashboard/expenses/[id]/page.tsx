import Link from "next/link";
import { notFound } from "next/navigation";
import { archiveExpenseAction } from "@/actions/expenses";
import { ReceiptForm } from "@/app/(dashboard)/dashboard/expenses/receipt-form";
import { ConfirmButton } from "@/components/layout/confirm-button";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { StatusBadge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { formatDate } from "@/lib/dates";
import { labelize } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/access";
import { getExpense } from "@/lib/services/expenses";
import { companySettings } from "@/lib/services/options";

export default async function ExpenseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "expenses.read")) return <Forbidden />;
  const { id } = await params;
  const [expense, settings] = await Promise.all([getExpense(user, id), companySettings()]);
  if (!expense) notFound();
  const archived = Boolean(expense.archivedAt);

  return (
    <div>
      <PageHeader
        title={expense.title}
        description={labelize(expense.category)}
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Expenses", href: "/dashboard/expenses" }, { label: expense.title }]}
        action={
          <div className="flex flex-wrap items-center gap-4">
            {!archived && can(user, "expenses.update") ? (
              <Link href={`/dashboard/expenses/${expense.id}/edit`} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-white">
                Edit
              </Link>
            ) : null}
            {!archived && can(user, "expenses.delete") ? (
              <ConfirmButton label="Archive" confirm="Archive this expense? The record stays in the system." action={archiveExpenseAction.bind(null, expense.id)} />
            ) : null}
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-border bg-white p-5 shadow-sm lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-semibold">Expense</h2>
            <StatusBadge status={archived ? "ARCHIVED" : "ACTIVE"} />
          </div>
          <dl className="space-y-2 text-sm">
            <Row label="Amount" value={formatMoney(expense.amount, settings.currency)} />
            <Row label="Category" value={labelize(expense.category)} />
            <Row label="Date" value={formatDate(expense.date)} />
            <Row label="Method" value={labelize(expense.method)} />
            <Row label="Recorded by" value={expense.createdBy.name} />
            {archived ? <Row label="Archived" value={formatDate(expense.archivedAt)} /> : null}
          </dl>
          {expense.description ? <p className="mt-4 whitespace-pre-wrap text-sm text-muted">{expense.description}</p> : null}
        </section>
        <section className="rounded-xl border border-border bg-white p-5 shadow-sm">
          <h2 className="mb-3 font-semibold">Receipts</h2>
          {expense.documents.length === 0 ? <p className="text-sm text-muted">No receipt uploaded.</p> : null}
          <ul className="mb-4 divide-y divide-border">
            {expense.documents.map((document) => (
              <li key={document.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <Link href={`/dashboard/documents/${document.id}`} className="font-medium text-primary">
                  {document.originalName}
                </Link>
                <span className="text-muted">{formatDate(document.createdAt)}</span>
              </li>
            ))}
          </ul>
          {!archived && can(user, "expenses.update") ? <ReceiptForm expenseId={expense.id} /> : null}
        </section>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{value || "—"}</dd>
    </div>
  );
}
