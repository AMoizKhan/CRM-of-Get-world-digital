import { ExpenseForm } from "@/app/(dashboard)/dashboard/expenses/expense-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { businessToday } from "@/lib/services/invoices";
import { companySettings } from "@/lib/services/options";

export default async function NewExpensePage() {
  const user = await requireUser();
  if (!can(user, "expenses.create")) return <Forbidden />;
  const settings = await companySettings();

  return (
    <div>
      <PageHeader
        title="Add expense"
        description="Receipts can be attached after the expense is saved."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Expenses", href: "/dashboard/expenses" }, { label: "New" }]}
      />
      <ExpenseForm
        currency={settings.currency || "USD"}
        initial={{
          title: "",
          category: "SOFTWARE",
          amount: "",
          date: businessToday(settings.timezone),
          method: "BANK_TRANSFER",
          description: "",
        }}
      />
    </div>
  );
}
