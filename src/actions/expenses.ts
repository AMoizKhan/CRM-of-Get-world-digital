"use server";

import { revalidatePath } from "next/cache";
import { safeError } from "@/lib/activity";
import { authorize } from "@/lib/auth/session";
import { pushSoftDeleteToGoogleSheet, syncExpenseToSheet } from "@/lib/google-sheets";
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
    const expense = id ? await updateExpense(auth.user, id, parsed.data) : await createExpense(auth.user, parsed.data);
    await syncExpenseToSheet(expense);
    refreshExpense(expense.id);
    return { ok: true, id: expense.id, message: id ? "Expense updated." : "Expense created." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function archiveExpenseAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("expenses.delete");
    if (!auth.ok) return auth;
    await archiveExpense(auth.user, id);
    await pushSoftDeleteToGoogleSheet("finance", id);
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
