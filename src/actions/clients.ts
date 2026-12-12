"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { safeError } from "@/lib/activity";
import {
  createSheetRecord,
  isSheetConfigured,
  pushSoftDeleteToGoogleSheet,
  syncClientToSheet,
  updateSheetRecord,
} from "@/lib/google-sheets";
import { archiveClient, createClient, updateClient } from "@/lib/services/clients";
import { validationFailure } from "@/lib/validation/common";
import { clientSchema } from "@/lib/validation/schemas";
import type { ActionResult } from "@/types/auth";

export async function saveClientAction(id: string | null, input: unknown): Promise<ActionResult> {
  try {
    const auth = await authorize(id ? "clients.update" : "clients.create");
    if (!auth.ok) return auth;
    const parsed = clientSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);

    let clientId: string;
    try {
      const client = id ? await updateClient(auth.user, id, parsed.data) : await createClient(auth.user, parsed.data);
      clientId = client.id;
      await syncClientToSheet(client);
    } catch (error) {
      if (!isSheetConfigured("clients")) throw error;
      const sheetRes = id
        ? await updateSheetRecord("clients", id, parsed.data, { conflictStrategy: "crm_wins", syncSource: "CRM" })
        : await createSheetRecord("clients", parsed.data, { syncSource: "CRM" });
      clientId = sheetRes.record.id;
    }

    revalidatePath("/dashboard/clients");
    return { ok: true, id: clientId, message: id ? "Client updated." : "Client created." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function archiveClientAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("clients.delete");
    if (!auth.ok) return auth;
    try {
      await archiveClient(auth.user, id);
      await pushSoftDeleteToGoogleSheet("clients", id);
    } catch (error) {
      if (!isSheetConfigured("clients")) throw error;
      const res = await pushSoftDeleteToGoogleSheet("clients", id);
      if (!res.synced) throw error;
    }
    revalidatePath("/dashboard/clients");
    return { ok: true, message: "Client archived." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}
