"use server";

import { revalidatePath } from "next/cache";
import { logActivity, safeError } from "@/lib/activity";
import { authorize } from "@/lib/auth/session";
import { sendMail } from "@/lib/email";
import { isSheetConfigured, syncInvoiceToSheet, createSheetRecord, updateSheetRecord } from "@/lib/google-sheets";
import { invoiceTextSummary, toInvoiceDocument } from "@/lib/pdf/invoice";
import { companySettings } from "@/lib/services/options";
import { cancelInvoice, createInvoice, getInvoice, updateInvoice } from "@/lib/services/invoices";
import { validationFailure } from "@/lib/validation/common";
import { invoiceSchema } from "@/lib/validation/schemas";
import type { ActionResult } from "@/types/auth";

function refreshInvoice(id: string, clientId?: string | null) {
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/invoices");
  revalidatePath(`/dashboard/invoices/${id}`);
  if (clientId) revalidatePath(`/dashboard/clients/${clientId}`);
}

export async function saveInvoiceAction(id: string | null, input: unknown): Promise<ActionResult> {
  try {
    const auth = await authorize(id ? "invoices.update" : "invoices.create");
    if (!auth.ok) return auth;
    const parsed = invoiceSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);

    let invoiceId: string;
    let clientId: string | null = parsed.data.clientId || null;
    try {
      const invoice = id ? await updateInvoice(auth.user, id, parsed.data) : await createInvoice(auth.user, parsed.data);
      invoiceId = invoice.id;
      clientId = invoice.clientId;
      await syncInvoiceToSheet(invoice);
    } catch (error) {
      if (!isSheetConfigured("finance")) throw error;
      const sheetPayload = {
        recordType: "INVOICE" as const,
        clientId: parsed.data.clientId,
        projectId: parsed.data.projectId || "",
        issueDate: parsed.data.issueDate,
        dueDate: parsed.data.dueDate,
        status: parsed.data.status,
        notes: parsed.data.notes || "",
      };
      const sheetRes = id
        ? await updateSheetRecord("finance", id, sheetPayload, { conflictStrategy: "crm_wins", syncSource: "CRM" })
        : await createSheetRecord("finance", sheetPayload, { syncSource: "CRM" });
      invoiceId = sheetRes.record.id;
    }

    refreshInvoice(invoiceId, clientId);
    return { ok: true, id: invoiceId, message: id ? "Invoice updated." : "Invoice created." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function cancelInvoiceAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("invoices.update");
    if (!auth.ok) return auth;
    let clientId: string | null = null;
    try {
      const invoice = await cancelInvoice(auth.user, id);
      clientId = invoice.clientId;
      await syncInvoiceToSheet(invoice);
    } catch (error) {
      if (!isSheetConfigured("finance")) throw error;
      await updateSheetRecord("finance", id, { status: "CANCELLED" }, { conflictStrategy: "crm_wins", syncSource: "CRM" });
    }
    refreshInvoice(id, clientId);
    return { ok: true, message: "Invoice cancelled." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function sendInvoiceEmailAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("invoices.update");
    if (!auth.ok) return auth;
    const invoice = await getInvoice(auth.user, id);
    if (!invoice) return { ok: false, error: "Invoice not found." };
    if (!invoice.client.email) return { ok: false, error: "This client does not have an email address." };
    const company = await companySettings();
    const text = invoiceTextSummary(toInvoiceDocument({ company, invoice, client: invoice.client }));
    const delivery = await sendMail({
      to: invoice.client.email,
      subject: `Invoice ${invoice.number} from ${company.companyName || "GetWorld Digital"}`,
      text,
    });
    if (!delivery.sent) return { ok: false, error: delivery.reason };
    await logActivity({
      userId: auth.user.id,
      action: "invoice.emailed",
      entityType: "Invoice",
      entityId: invoice.id,
      metadata: { number: invoice.number, to: invoice.client.email },
    });
    return { ok: true, message: "Invoice emailed." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}
