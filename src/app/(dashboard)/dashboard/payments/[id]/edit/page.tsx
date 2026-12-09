import { notFound } from "next/navigation";
import { PaymentForm } from "@/app/(dashboard)/dashboard/payments/payment-form";
import { Forbidden } from "@/components/layout/list-controls";
import { PageHeader } from "@/components/layout/page-header";
import { requireUser } from "@/lib/auth/session";
import { isoDate } from "@/lib/dates";
import { money } from "@/lib/money";
import { can } from "@/lib/permissions/access";
import { invoiceChoices } from "@/lib/services/invoices";
import { clientOptions, companySettings, projectOptions } from "@/lib/services/options";
import { getPayment } from "@/lib/services/payments";

export default async function EditPaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!can(user, "payments.update")) return <Forbidden />;
  const { id } = await params;
  const [payment, settings, clients, projects] = await Promise.all([
    getPayment(user, id),
    companySettings(),
    clientOptions(),
    projectOptions(user),
  ]);
  if (!payment) notFound();
  const choices = can(user, "invoices.read") ? await invoiceChoices(user) : [];
  const invoices = choices.map((invoice) => ({
    id: invoice.id,
    number: invoice.number,
    clientId: invoice.clientId,
    currency: invoice.currency,
    status: invoice.status,
  }));
  if (payment.invoice && !invoices.some((invoice) => invoice.id === payment.invoice?.id)) {
    invoices.push({
      id: payment.invoice.id,
      number: payment.invoice.number,
      clientId: payment.clientId,
      currency: payment.invoice.currency,
      status: payment.invoice.status,
    });
  }

  return (
    <div>
      <PageHeader
        title={`Edit ${payment.reference}`}
        crumbs={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Payments", href: "/dashboard/payments" },
          { label: payment.reference, href: `/dashboard/payments/${payment.id}` },
          { label: "Edit" },
        ]}
      />
      <PaymentForm
        id={payment.id}
        currency={payment.invoice?.currency || settings.currency}
        clients={clients}
        projects={projects}
        invoices={invoices}
        initialKey={payment.idempotencyKey}
        initial={{
          clientId: payment.clientId,
          invoiceId: payment.invoiceId || "",
          projectId: payment.projectId || "",
          amount: money(payment.amount.toString()).toFixed(2),
          method: payment.method,
          status: payment.status,
          paidAt: isoDate(payment.paidAt),
          notes: payment.notes || "",
        }}
      />
    </div>
  );
}
