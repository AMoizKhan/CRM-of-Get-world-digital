"use server";

import { revalidatePath } from "next/cache";
import { authorize, authorizeAny } from "@/lib/auth/session";
import { safeError } from "@/lib/activity";
import { saveUpload } from "@/lib/files";
import { isSheetConfigured, syncCompanyToSheet } from "@/lib/google-sheets";
import { changeOwnPassword, saveCompanyProfile, saveOwnPreferences } from "@/lib/services/settings";
import { validationFailure } from "@/lib/validation/common";
import { companySchema, passwordChangeSchema, preferenceSchema } from "@/lib/validation/schemas";
import type { ActionResult } from "@/types/auth";

export async function saveCompanyAction(formData: FormData): Promise<ActionResult> {
  try {
    const auth = await authorize("settings.manage");
    if (!auth.ok) return auth;
    const input = {
      companyName: String(formData.get("companyName") || ""),
      website: String(formData.get("website") || ""),
      email: String(formData.get("email") || ""),
      phone: String(formData.get("phone") || ""),
      address: String(formData.get("address") || ""),
      invoicePrefix: String(formData.get("invoicePrefix") || ""),
      currency: String(formData.get("currency") || ""),
      timezone: String(formData.get("timezone") || ""),
      taxRate: String(formData.get("taxRate") || ""),
      invoiceNotes: String(formData.get("invoiceNotes") || ""),
    };
    const parsed = companySchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);

    let logoStoredName: string | null | undefined = undefined;
    const logo = formData.get("logo");
    if (logo instanceof File && logo.size > 0) {
      const saved = await saveUpload(logo);
      logoStoredName = saved.storedName;
    }

    try {
      const saved = await saveCompanyProfile(auth.user, parsed.data, logoStoredName);
      await syncCompanyToSheet(saved);
    } catch (error) {
      if (!isSheetConfigured("company")) throw error;
      const res = await syncCompanyToSheet({ id: "default", ...parsed.data });
      if (!res.synced) throw error;
    }
    revalidatePath("/dashboard/settings");
    return { ok: true, message: "Company settings saved." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function changePasswordAction(input: unknown): Promise<ActionResult> {
  try {
    const auth = await authorizeAny(["settings.read", "settings.manage"]);
    if (!auth.ok) return auth;
    const parsed = passwordChangeSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    await changeOwnPassword(auth.user, parsed.data.currentPassword, parsed.data.newPassword);
    return { ok: true, message: "Password updated. Other sessions were signed out." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function savePreferencesAction(input: unknown): Promise<ActionResult> {
  try {
    const auth = await authorize("settings.read");
    if (!auth.ok) return auth;
    const parsed = preferenceSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    await saveOwnPreferences(auth.user, parsed.data.timezone, parsed.data.prefs);
    revalidatePath("/dashboard/settings");
    return { ok: true, message: "Preferences saved." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}