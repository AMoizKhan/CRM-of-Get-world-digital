import { InvoiceForm } from "@/app/(dashboard)/dashboard/invoices/invoice-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { money } from "@/lib/money";
import { can } from "@/lib/permissions/access";
import { businessToday } from "@/lib/services/invoices";
import { clientOptions, companySettings, projectOptions } from "@/lib/services/options";
import { one } from "@/lib/utils";

function plusDays(iso: string, days: number) {
  const [year, month, day] = iso.split("-").map((part) => Number.parseInt(part, 10));
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  if (!can(user, "invoices.create")) return <Forbidden />;
  const params = await searchParams;
  const [settings, clients, projects] = await Promise.all([companySettings(), clientOptions(), projectOptions(user)]);
  const today = businessToday(settings.timezone);
  const requestedClient = one(params.clientId) || "";
  const clientId = clients.some((client) => client.id === requestedClient) ? requestedClient : "";

  return (
    <div>
      <PageHeader
        title="New invoice"
        description="Totals are calculated from the line items when you save."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Invoices", href: "/dashboard/invoices" }, { label: "New" }]}
      />
      <InvoiceForm
        currency={settings.currency || "USD"}
        clients={clients}
        projects={projects}
        initial={{
          clientId,
          projectId: "",
          issueDate: today,
          dueDate: plusDays(today, 14),
          discount: "0.00",
          taxRate: money(settings.taxRate.toString()).toFixed(2),
          notes: "",
          status: "DRAFT",
          items: [{ description: "", quantity: "1", unitPrice: "" }],
        }}
      />
    </div>
  );
}
