"use server";

import { revalidatePath } from "next/cache";
import { safeError } from "@/lib/activity";
import { authorize } from "@/lib/auth/session";
import { syncPaymentToSheet } from "@/lib/google-sheets";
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
    const payment = id ? await updatePayment(auth.user, id, parsed.data) : await createPayment(auth.user, parsed.data);
    await syncPaymentToSheet(payment);
    revalidatePath("/dashboard");
    revalidatePath("/dashboard/payments");
    revalidatePath(`/dashboard/payments/${payment.id}`);
    revalidatePath("/dashboard/invoices");
    if (payment.invoiceId) revalidatePath(`/dashboard/invoices/${payment.invoiceId}`);
    revalidatePath(`/dashboard/clients/${payment.clientId}`);
    return { ok: true, id: payment.id, message: id ? "Payment updated." : "Payment recorded." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}
