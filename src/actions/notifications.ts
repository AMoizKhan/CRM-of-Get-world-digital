"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { safeError } from "@/lib/activity";
import { deleteNotification, markAllNotificationsRead, markNotificationRead } from "@/lib/services/notifications-list";
import type { ActionResult } from "@/types/auth";

export async function markNotificationReadAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("notifications.read");
    if (!auth.ok) return auth;
    await markNotificationRead(auth.user, id);
    revalidatePath("/dashboard/notifications");
    return { ok: true, message: "Marked as read." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function markAllNotificationsReadAction(): Promise<ActionResult> {
  try {
    const auth = await authorize("notifications.read");
    if (!auth.ok) return auth;
    await markAllNotificationsRead(auth.user);
    revalidatePath("/dashboard/notifications");
    return { ok: true, message: "All notifications marked as read." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function deleteNotificationAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("notifications.read");
    if (!auth.ok) return auth;
    await deleteNotification(auth.user, id);
    revalidatePath("/dashboard/notifications");
    return { ok: true, message: "Notification deleted." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}