"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { safeError } from "@/lib/activity";
import { pushSoftDeleteToGoogleSheet, syncClientToSheet } from "@/lib/google-sheets";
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
    const client = id ? await updateClient(auth.user, id, parsed.data) : await createClient(auth.user, parsed.data);
    await syncClientToSheet(client);
    revalidatePath("/dashboard/clients");
    return { ok: true, id: client.id, message: id ? "Client updated." : "Client created." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function archiveClientAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("clients.delete");
    if (!auth.ok) return auth;
    await archiveClient(auth.user, id);
    await pushSoftDeleteToGoogleSheet("clients", id);
    revalidatePath("/dashboard/clients");
    return { ok: true, message: "Client archived." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}
