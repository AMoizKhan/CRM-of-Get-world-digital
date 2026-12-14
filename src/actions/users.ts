"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { safeError } from "@/lib/activity";
import { db } from "@/lib/db";
import { pushSoftDeleteToGoogleSheet, syncUserToSheet } from "@/lib/google-sheets";
import {
  activateUser,
  createUserAccount,
  deactivateUser,
  deleteUserAccount,
  updateUserAccount,
} from "@/lib/services/users";
import { validationFailure } from "@/lib/validation/common";
import { userSchema } from "@/lib/validation/schemas";
import type { ActionResult } from "@/types/auth";

async function pushUserProfileToSheet(userId: string) {
  const row = await db.user.findUnique({
    where: { id: userId },
    include: { role: { select: { name: true } } },
  });
  if (!row) return;
  await syncUserToSheet({
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    roleName: row.role?.name,
    designation: row.designation,
    department: row.department,
    status: row.status,
    allowedModules: row.allowedModules,
    joiningDate: row.joiningDate,
    lastLoginAt: row.lastLoginAt,
  });
}

export async function saveTeamMemberAction(id: string | null, input: unknown): Promise<ActionResult> {
  try {
    const permission = id ? "team.update" : "team.create";
    const auth = await authorize(permission);
    if (!auth.ok) return auth;
    const parsed = userSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    if (!id && !parsed.data.password?.trim()) {
      return { ok: false, error: "Enter a password.", fieldErrors: { password: ["Enter a password."] } };
    }
    const user = id
      ? await updateUserAccount(auth.user, id, parsed.data, "team")
      : await createUserAccount(auth.user, parsed.data, "team");
    await pushUserProfileToSheet(user.id);
    revalidatePath("/dashboard/team");
    revalidatePath("/dashboard/users");
    return { ok: true, id: user.id, message: id ? "Team member updated." : "Team member added." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function saveUserAction(id: string | null, input: unknown): Promise<ActionResult> {
  try {
    const permission = id ? "users.update" : "users.create";
    const auth = await authorize(permission);
    if (!auth.ok) return auth;
    const parsed = userSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    if (!id && !parsed.data.password?.trim()) {
      return { ok: false, error: "Enter a password.", fieldErrors: { password: ["Enter a password."] } };
    }
    const user = id
      ? await updateUserAccount(auth.user, id, parsed.data, "users")
      : await createUserAccount(auth.user, parsed.data, "users");
    await pushUserProfileToSheet(user.id);
    revalidatePath("/dashboard/users");
    revalidatePath("/dashboard/team");
    return { ok: true, id: user.id, message: id ? "User updated." : "User created." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function deactivateUserAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("users.delete");
    if (!auth.ok) return auth;
    await deactivateUser(auth.user, id);
    await pushUserProfileToSheet(id);
    revalidatePath("/dashboard/users");
    revalidatePath("/dashboard/team");
    return { ok: true, message: "User deactivated." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function activateUserAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("users.delete");
    if (!auth.ok) return auth;
    await activateUser(auth.user, id);
    await pushUserProfileToSheet(id);
    revalidatePath("/dashboard/users");
    revalidatePath("/dashboard/team");
    return { ok: true, message: "User activated." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function deleteUserAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("users.delete");
    if (!auth.ok) return auth;
    await deleteUserAccount(auth.user, id);
    await pushSoftDeleteToGoogleSheet("users", id);
    revalidatePath("/dashboard/users");
    revalidatePath("/dashboard/team");
    return { ok: true, message: "User deleted." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}