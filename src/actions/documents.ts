"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { safeError } from "@/lib/activity";
import { saveUpload } from "@/lib/files";
import { archiveDocument, createDocument } from "@/lib/services/documents";
import { optionalId, validationFailure } from "@/lib/validation/common";
import type { ActionResult } from "@/types/auth";

const documentUploadSchema = z.object({
  category: z.enum(["CONTRACT", "PROPOSAL", "INVOICE", "RECEIPT", "BRIEF", "IDENTITY", "OTHER"]),
  clientId: optionalId,
  projectId: optionalId,
  taskId: optionalId,
  ticketId: optionalId,
});

export async function uploadDocumentAction(formData: FormData): Promise<ActionResult> {
  try {
    const auth = await authorize("documents.create");
    if (!auth.ok) return auth;
    const file = formData.get("file");
    if (!(file instanceof File)) return { ok: false, error: "Choose a file to upload." };
    const parsed = documentUploadSchema.safeParse({
      category: String(formData.get("category") || "OTHER"),
      clientId: String(formData.get("clientId") || ""),
      projectId: String(formData.get("projectId") || ""),
      taskId: String(formData.get("taskId") || ""),
      ticketId: String(formData.get("ticketId") || ""),
    });
    if (!parsed.success) return validationFailure(parsed.error);

    const saved = await saveUpload(file);
    const doc = await createDocument(auth.user, {
      ...saved,
      category: parsed.data.category,
      clientId: parsed.data.clientId || null,
      projectId: parsed.data.projectId || null,
      taskId: parsed.data.taskId || null,
      ticketId: parsed.data.ticketId || null,
    });
    revalidatePath("/dashboard/documents");
    return { ok: true, id: doc.id, message: "Document uploaded." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function archiveDocumentAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("documents.delete");
    if (!auth.ok) return auth;
    await archiveDocument(auth.user, id);
    revalidatePath("/dashboard/documents");
    return { ok: true, message: "Document archived." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}