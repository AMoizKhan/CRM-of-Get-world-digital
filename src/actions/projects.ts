"use server";

import { revalidatePath } from "next/cache";
import { authorize, authorizeAny } from "@/lib/auth/session";
import { safeError } from "@/lib/activity";
import { pushSoftDeleteToGoogleSheet, syncProjectToSheet } from "@/lib/google-sheets";
import {
  addMilestone,
  addProjectComment,
  archiveProject,
  createProject,
  toggleMilestone,
  updateProject,
} from "@/lib/services/projects";
import { validationFailure } from "@/lib/validation/common";
import { milestoneSchema, projectCommentSchema, projectSchema } from "@/lib/validation/schemas";
import type { ActionResult } from "@/types/auth";

function revalidateProject(id: string) {
  revalidatePath("/dashboard/projects");
  revalidatePath(`/dashboard/projects/${id}`);
}

export async function saveProjectAction(id: string | null, input: unknown): Promise<ActionResult> {
  try {
    const auth = await authorize(id ? "projects.update" : "projects.create");
    if (!auth.ok) return auth;
    const parsed = projectSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    const project = id ? await updateProject(auth.user, id, parsed.data) : await createProject(auth.user, parsed.data);
    await syncProjectToSheet(project);
    revalidateProject(project.id);
    return { ok: true, id: project.id, message: id ? "Project updated." : "Project created." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function archiveProjectAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("projects.delete");
    if (!auth.ok) return auth;
    await archiveProject(auth.user, id);
    await pushSoftDeleteToGoogleSheet("projects", id);
    revalidateProject(id);
    return { ok: true, message: "Project archived." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function addMilestoneAction(input: unknown): Promise<ActionResult> {
  try {
    const auth = await authorize("projects.update");
    if (!auth.ok) return auth;
    const parsed = milestoneSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    await addMilestone(auth.user, parsed.data);
    revalidateProject(parsed.data.projectId);
    return { ok: true, message: "Milestone added." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function toggleMilestoneAction(projectId: string, milestoneId: string): Promise<ActionResult> {
  try {
    const auth = await authorize("projects.update");
    if (!auth.ok) return auth;
    await toggleMilestone(auth.user, projectId, milestoneId);
    revalidateProject(projectId);
    return { ok: true, message: "Milestone updated." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function addProjectCommentAction(input: unknown): Promise<ActionResult> {
  try {
    const auth = await authorizeAny(["projects.read", "projects.read.assigned"]);
    if (!auth.ok) return auth;
    const parsed = projectCommentSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    await addProjectComment(auth.user, parsed.data);
    revalidateProject(parsed.data.projectId);
    return { ok: true, message: "Comment added." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}
