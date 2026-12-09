"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { safeError } from "@/lib/activity";
import { createCalendarEvent, deleteCalendarEvent, updateCalendarEvent } from "@/lib/services/calendar";
import { validationFailure } from "@/lib/validation/common";
import { eventSchema } from "@/lib/validation/schemas";
import type { ActionResult } from "@/types/auth";

export async function saveCalendarEventAction(id: string | null, input: unknown): Promise<ActionResult> {
  try {
    const auth = await authorize(id ? "calendar.update" : "calendar.create");
    if (!auth.ok) return auth;
    const parsed = eventSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    const event = id
      ? await updateCalendarEvent(auth.user, id, parsed.data)
      : await createCalendarEvent(auth.user, parsed.data);
    revalidatePath("/dashboard/calendar");
    return { ok: true, id: event.id, message: id ? "Event updated." : "Event created." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function deleteCalendarEventAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("calendar.update");
    if (!auth.ok) return auth;
    await deleteCalendarEvent(auth.user, id);
    revalidatePath("/dashboard/calendar");
    return { ok: true, message: "Event deleted." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}