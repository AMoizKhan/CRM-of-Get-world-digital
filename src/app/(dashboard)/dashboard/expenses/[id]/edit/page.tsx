import Link from "next/link";
import { notFound } from "next/navigation";
import { ExpenseForm } from "@/app/(dashboard)/dashboard/expenses/expense-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { isoDate } from "@/lib/dates";
import { money } from "@/lib/money";
import { can } from "@/lib/permissions/access";
import { getExpense } from "@/lib/services/expenses";
import { companySettings } from "@/lib/services/options";

export default async function EditExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "expenses.update")) return <Forbidden />;
  const { id } = await params;
  const [expense, settings] = await Promise.all([getExpense(user, id), companySettings()]);
  if (!expense) notFound();
  const crumbs = [
    { label: "Dashboard", href: "/dashboard" },
    { label: "Expenses", href: "/dashboard/expenses" },
    { label: expense.title, href: `/dashboard/expenses/${expense.id}` },
    { label: "Edit" },
  ];
  if (expense.archivedAt) {
    return (
      <div>
        <PageHeader title="Edit expense" crumbs={crumbs} />
        <div className="rounded-xl border border-border bg-white p-6 shadow-sm">
          <p className="text-sm">Archived expenses cannot be edited.</p>
          <Link href={`/dashboard/expenses/${expense.id}`} className="mt-3 inline-block text-sm font-medium text-primary">
            Back to expense
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title={`Edit ${expense.title}`} crumbs={crumbs} />
      <ExpenseForm
        id={expense.id}
        currency={settings.currency || "USD"}
        initial={{
          title: expense.title,
          category: expense.category,
          amount: money(expense.amount.toString()).toFixed(2),
          date: isoDate(expense.date),
          method: expense.method,
          description: expense.description || "",
        }}
      />
    </div>
  );
}
