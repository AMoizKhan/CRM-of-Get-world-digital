"use server";

import { revalidatePath } from "next/cache";
import { safeError } from "@/lib/activity";
import { authorize } from "@/lib/auth/session";
import { createSheetRecord, isSheetConfigured, syncPaymentToSheet, updateSheetRecord } from "@/lib/google-sheets";
import { createPayment, updatePayment } from "@/lib/services/payments";
import { validationFailure } from "@/lib/validation/common";
import { paymentSchema } from "@/lib/validation/schemas";
import type { ActionResult } from "@/types/auth";

export async function savePaymentAction(id: string | null, input: unknown): Promise<ActionResult> {
  try {
    const auth = await authorize(id ? "payments.update" : "payments.create");
    if (!auth.ok) return auth;
    const parsed = paymentSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);

    let paymentId: string;
    let invoiceId: string | null = parsed.data.invoiceId || null;
    let clientId: string = parsed.data.clientId;
    try {
      const payment = id ? await updatePayment(auth.user, id, parsed.data) : await createPayment(auth.user, parsed.data);
      paymentId = payment.id;
      invoiceId = payment.invoiceId;
      clientId = payment.clientId;
      await syncPaymentToSheet(payment);
    } catch (error) {
      if (!isSheetConfigured("finance")) throw error;
      const sheetPayload = {
        recordType: "PAYMENT" as const,
        clientId: parsed.data.clientId,
        projectId: parsed.data.projectId || "",
        method: parsed.data.method,
        amount: parsed.data.amount,
        paidAt: parsed.data.paidAt,
        status: parsed.data.status,
        notes: parsed.data.notes || "",
      };
      const sheetRes = id
        ? await updateSheetRecord("finance", id, sheetPayload, { conflictStrategy: "crm_wins", syncSource: "CRM" })
        : await createSheetRecord("finance", sheetPayload, { syncSource: "CRM" });
      paymentId = sheetRes.record.id;
    }

    revalidatePath("/dashboard");
    revalidatePath("/dashboard/payments");
    revalidatePath(`/dashboard/payments/${paymentId}`);
    revalidatePath("/dashboard/invoices");
    if (invoiceId) revalidatePath(`/dashboard/invoices/${invoiceId}`);
    revalidatePath(`/dashboard/clients/${clientId}`);
    return { ok: true, id: paymentId, message: id ? "Payment updated." : "Payment recorded." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}
