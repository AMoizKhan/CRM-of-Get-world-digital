"use server";

import { revalidatePath } from "next/cache";
import { safeError } from "@/lib/activity";
import { authorize } from "@/lib/auth/session";
import {
  createSheetRecord,
  isSheetConfigured,
  pushSoftDeleteToGoogleSheet,
  syncExpenseToSheet,
  updateSheetRecord,
} from "@/lib/google-sheets";
import { archiveExpense, attachExpenseReceipt, createExpense, updateExpense } from "@/lib/services/expenses";
import { validationFailure } from "@/lib/validation/common";
import { expenseSchema } from "@/lib/validation/schemas";
import type { ActionResult } from "@/types/auth";

function refreshExpense(id: string) {
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/expenses");
  revalidatePath(`/dashboard/expenses/${id}`);
}

export async function saveExpenseAction(id: string | null, input: unknown): Promise<ActionResult> {
  try {
    const auth = await authorize(id ? "expenses.update" : "expenses.create");
    if (!auth.ok) return auth;
    const parsed = expenseSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);

    let expenseId: string;
    try {
      const expense = id ? await updateExpense(auth.user, id, parsed.data) : await createExpense(auth.user, parsed.data);
      expenseId = expense.id;
      await syncExpenseToSheet(expense);
    } catch (error) {
      if (!isSheetConfigured("finance")) throw error;
      const sheetPayload = {
        recordType: "EXPENSE" as const,
        title: parsed.data.title,
        category: parsed.data.category,
        method: parsed.data.method,
        amount: parsed.data.amount,
        issueDate: parsed.data.date,
        paidAt: parsed.data.date,
        status: "ACTIVE",
        notes: parsed.data.description || "",
      };
      const sheetRes = id
        ? await updateSheetRecord("finance", id, sheetPayload, { conflictStrategy: "crm_wins", syncSource: "CRM" })
        : await createSheetRecord("finance", sheetPayload, { syncSource: "CRM" });
      expenseId = sheetRes.record.id;
    }

    refreshExpense(expenseId);
    return { ok: true, id: expenseId, message: id ? "Expense updated." : "Expense created." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function archiveExpenseAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("expenses.delete");
    if (!auth.ok) return auth;
    try {
      await archiveExpense(auth.user, id);
      await pushSoftDeleteToGoogleSheet("finance", id);
    } catch (error) {
      if (!isSheetConfigured("finance")) throw error;
      const res = await pushSoftDeleteToGoogleSheet("finance", id);
      if (!res.synced) throw error;
    }
    refreshExpense(id);
    return { ok: true, message: "Expense archived." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function uploadExpenseReceiptAction(formData: FormData): Promise<ActionResult> {
  try {
    const auth = await authorize("expenses.update");
    if (!auth.ok) return auth;
    const expenseId = String(formData.get("expenseId") || "");
    const file = formData.get("file");
    if (!expenseId) return { ok: false, error: "Expense is missing." };
    if (!(file instanceof File)) return { ok: false, error: "Choose a file to upload." };
    await attachExpenseReceipt(auth.user, expenseId, file);
    refreshExpense(expenseId);
    return { ok: true, message: "Receipt uploaded." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}
