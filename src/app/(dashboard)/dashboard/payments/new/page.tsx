import { PaymentForm } from "@/app/(dashboard)/dashboard/payments/payment-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/access";
import { businessToday, invoiceChoices } from "@/lib/services/invoices";
import { clientOptions, companySettings, projectOptions } from "@/lib/services/options";
import { one } from "@/lib/utils";

export default async function NewPaymentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  if (!can(user, "payments.create")) return <Forbidden />;
  const params = await searchParams;
  const [settings, clients, projects, invoices] = await Promise.all([
    companySettings(),
    clientOptions(),
    projectOptions(user),
    can(user, "invoices.read") ? invoiceChoices(user) : Promise.resolve([]),
  ]);
  const requestedInvoice = invoices.find((invoice) => invoice.id === one(params.invoiceId));
  const requestedClient = one(params.clientId) || "";
  const clientId = requestedInvoice?.clientId || (clients.some((client) => client.id === requestedClient) ? requestedClient : "");
  const today = businessToday(settings.timezone);

  return (
    <div>
      <PageHeader
        title="Record payment"
        description="Completed payments update the linked invoice balance in the same save."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Payments", href: "/dashboard/payments" }, { label: "New" }]}
      />
      <PaymentForm
        currency={settings.currency || "USD"}
        clients={clients}
        projects={projects}
        invoices={invoices.map((invoice) => ({
          id: invoice.id,
          number: invoice.number,
          clientId: invoice.clientId,
          currency: invoice.currency,
          status: invoice.status,
        }))}
        initial={{
          clientId,
          invoiceId: requestedInvoice?.id || "",
          projectId: "",
          amount: "",
          method: "BANK_TRANSFER",
          status: "COMPLETED",
          paidAt: today,
          notes: "",
        }}
      />
    </div>
  );
}
