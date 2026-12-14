"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { safeError } from "@/lib/activity";
import { pushSoftDeleteToGoogleSheet, syncClientToSheet, syncLeadToSheet } from "@/lib/google-sheets";
import { archiveLead, convertLeadToClient, createLead, updateLead } from "@/lib/services/leads";
import { validationFailure } from "@/lib/validation/common";
import { leadSchema } from "@/lib/validation/schemas";
import type { ActionResult } from "@/types/auth";

export async function saveLeadAction(id: string | null, input: unknown): Promise<ActionResult> {
  try {
    const auth = await authorize(id ? "leads.update" : "leads.create");
    if (!auth.ok) return auth;
    const parsed = leadSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    const lead = id ? await updateLead(auth.user, id, parsed.data) : await createLead(auth.user, parsed.data);
    await syncLeadToSheet(lead);
    revalidatePath("/dashboard/leads");
    revalidatePath(`/dashboard/leads/${lead.id}`);
    return { ok: true, id: lead.id, message: id ? "Lead updated." : "Lead created." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function archiveLeadAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("leads.delete");
    if (!auth.ok) return auth;
    await archiveLead(auth.user, id);
    await pushSoftDeleteToGoogleSheet("leads", id);
    revalidatePath("/dashboard/leads");
    return { ok: true, message: "Lead archived." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function convertLeadAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("leads.convert");
    if (!auth.ok) return auth;
    const client = await convertLeadToClient(auth.user, id);
    await syncClientToSheet(client);
    revalidatePath("/dashboard/leads");
    revalidatePath(`/dashboard/leads/${id}`);
    revalidatePath("/dashboard/clients");
    revalidatePath(`/dashboard/clients/${client.id}`);
    return { ok: true, id: client.id, message: "Lead converted to client." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}