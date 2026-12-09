"use server";

import { revalidatePath } from "next/cache";
import { authorize, authorizeAny } from "@/lib/auth/session";
import { safeError } from "@/lib/activity";
import { prisma } from "@/lib/db";
import { saveUpload } from "@/lib/files";
import { addTaskComment, archiveTask, createTask, getTask, updateTask } from "@/lib/services/tasks";
import { validationFailure } from "@/lib/validation/common";
import { commentSchema, taskSchema } from "@/lib/validation/schemas";
import type { ActionResult } from "@/types/auth";

export async function saveTaskAction(id: string | null, input: unknown): Promise<ActionResult> {
  try {
    if (id) {
      const auth = await authorize("tasks.update");
      if (!auth.ok) return auth;
      const parsed = taskSchema.safeParse(input);
      if (!parsed.success) return validationFailure(parsed.error);
      const task = await updateTask(auth.user, id, parsed.data);
      revalidatePath("/dashboard/tasks");
      revalidatePath(`/dashboard/tasks/${task.id}`);
      return { ok: true, id: task.id, message: "Task updated." };
    }
    const auth = await authorize("tasks.create");
    if (!auth.ok) return auth;
    const parsed = taskSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    const task = await createTask(auth.user, parsed.data);
    revalidatePath("/dashboard/tasks");
    return { ok: true, id: task.id, message: "Task created." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function archiveTaskAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("tasks.delete");
    if (!auth.ok) return auth;
    await archiveTask(auth.user, id);
    revalidatePath("/dashboard/tasks");
    return { ok: true, message: "Task archived." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function addTaskCommentAction(taskId: string, input: unknown): Promise<ActionResult> {
  try {
    const auth = await authorizeAny(["tasks.read", "tasks.read.assigned"]);
    if (!auth.ok) return auth;
    const parsed = commentSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    await addTaskComment(auth.user, taskId, parsed.data.body);
    revalidatePath(`/dashboard/tasks/${taskId}`);
    return { ok: true, message: "Comment added." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function uploadTaskFileAction(formData: FormData): Promise<ActionResult> {
  try {
    const auth = await authorizeAny(["tasks.read", "tasks.read.assigned"]);
    if (!auth.ok) return auth;
    const taskId = String(formData.get("taskId") || "");
    const file = formData.get("file");
    if (!taskId) return { ok: false, error: "Task is missing." };
    if (!(file instanceof File)) return { ok: false, error: "Choose a file to upload." };
    const task = await getTask(auth.user, taskId);
    if (!task) return { ok: false, error: "Task not found." };
    const saved = await saveUpload(file);
    await prisma.document.create({
      data: {
        ...saved,
        taskId,
        projectId: task.projectId,
        uploadedById: auth.user.id,
      },
    });
    revalidatePath(`/dashboard/tasks/${taskId}`);
    return { ok: true, message: "File uploaded." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}