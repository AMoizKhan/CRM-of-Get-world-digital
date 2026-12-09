"use server";

import { revalidatePath } from "next/cache";
import { authorize, authorizeAny } from "@/lib/auth/session";
import { safeError } from "@/lib/activity";
import { prisma } from "@/lib/db";
import { saveUpload } from "@/lib/files";
import {
  addTicketComment,
  archiveTicket,
  createTicket,
  getTicket,
  updateTicket,
} from "@/lib/services/tickets";
import { validationFailure } from "@/lib/validation/common";
import { ticketCommentSchema, ticketSchema } from "@/lib/validation/schemas";
import type { ActionResult } from "@/types/auth";

export async function saveTicketAction(id: string | null, input: unknown): Promise<ActionResult> {
  try {
    if (id) {
      const auth = await authorize("tickets.update");
      if (!auth.ok) return auth;
      const parsed = ticketSchema.safeParse(input);
      if (!parsed.success) return validationFailure(parsed.error);
      const ticket = await updateTicket(auth.user, id, parsed.data);
      revalidatePath("/dashboard/tickets");
      revalidatePath(`/dashboard/tickets/${ticket.id}`);
      return { ok: true, id: ticket.id, message: "Ticket updated." };
    }
    const auth = await authorize("tickets.create");
    if (!auth.ok) return auth;
    const parsed = ticketSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    const ticket = await createTicket(auth.user, parsed.data);
    revalidatePath("/dashboard/tickets");
    return { ok: true, id: ticket.id, message: "Ticket created." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function archiveTicketAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("tickets.delete");
    if (!auth.ok) return auth;
    await archiveTicket(auth.user, id);
    revalidatePath("/dashboard/tickets");
    return { ok: true, message: "Ticket archived." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function addTicketCommentAction(input: unknown): Promise<ActionResult> {
  try {
    const auth = await authorizeAny(["tickets.read", "tickets.read.assigned"]);
    if (!auth.ok) return auth;
    const parsed = ticketCommentSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    await addTicketComment(auth.user, parsed.data.ticketId, parsed.data.body, parsed.data.isInternal);
    revalidatePath(`/dashboard/tickets/${parsed.data.ticketId}`);
    return { ok: true, message: "Comment added." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function uploadTicketFileAction(formData: FormData): Promise<ActionResult> {
  try {
    const auth = await authorizeAny(["tickets.read", "tickets.read.assigned"]);
    if (!auth.ok) return auth;
    const ticketId = String(formData.get("ticketId") || "");
    const file = formData.get("file");
    if (!ticketId) return { ok: false, error: "Ticket is missing." };
    if (!(file instanceof File)) return { ok: false, error: "Choose a file to upload." };
    const ticket = await getTicket(auth.user, ticketId);
    if (!ticket) return { ok: false, error: "Ticket not found." };
    const saved = await saveUpload(file);
    await prisma.document.create({
      data: {
        ...saved,
        ticketId,
        clientId: ticket.clientId,
        projectId: ticket.projectId,
        uploadedById: auth.user.id,
      },
    });
    revalidatePath(`/dashboard/tickets/${ticketId}`);
    return { ok: true, message: "File uploaded." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}