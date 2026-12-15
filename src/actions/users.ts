"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { resolveAppOriginFromHeaders, sendNewUserCredentialEmail } from "@/lib/auth/account-emails";
import { safeError } from "@/lib/activity";
import { db } from "@/lib/db";
import { pushAllSupabaseToGoogleSheet, syncUserToSheet } from "@/lib/google-sheets";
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

async function pushUserProfileToSheet(userId: string, passwordOverride?: string) {
  try {
    await pushAllSupabaseToGoogleSheet("users", {
      ...(passwordOverride !== undefined ? { passwordOverrides: { [userId]: passwordOverride } } : {}),
    });
    return;
  } catch {
    /* fallback to single row sync */
  }
  const row = await db.user.findUnique({
    where: { id: userId },
    include: { role: { select: { name: true } } },
  });
  if (!row) return;
  await syncUserToSheet({
    id: row.id,
    name: row.name,
    email: row.email,
    password: passwordOverride,
    phone: row.phone,
    roleName: row.role?.name,
    designation: row.designation,
    department: row.department,
    status: row.deletedAt ? "DELETED" : row.status,
    allowedModules: row.allowedModules,
    joiningDate: row.joiningDate,
    lastLoginAt: row.lastLoginAt,
  });
}

async function handleSaveAccount(
  id: string | null,
  input: unknown,
  mode: "team" | "users",
): Promise<ActionResult> {
  const permission = mode === "team" ? (id ? "team.update" : "team.create") : id ? "users.update" : "users.create";
  const auth = await authorize(permission);
  if (!auth.ok) return auth;

  const parsed = userSchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);

  const passwordMode = parsed.data.passwordMode === "invite" ? "invite" : "manual";
  const manualPassword = parsed.data.password?.trim() || "";

  if (!id && passwordMode === "manual" && !manualPassword) {
    return { ok: false, error: "Enter a password.", fieldErrors: { password: ["Enter a password."] } };
  }

  if (id) {
    const updated = await updateUserAccount(auth.user, id, parsed.data, mode);
    await pushUserProfileToSheet(updated.id, manualPassword || undefined);
    revalidatePath("/dashboard/users");
    revalidatePath("/dashboard/team");
    return {
      ok: true,
      id: updated.id,
      message: mode === "team" ? "Team member updated." : "User updated.",
    };
  }

  const created = await createUserAccount(auth.user, parsed.data, mode);
  const headerStore = await headers();
  const origin = resolveAppOriginFromHeaders(headerStore);
  const loginUrl = `${origin}/login`;
  const setupLink = created.setupToken
    ? `${origin}/reset-password?token=${encodeURIComponent(created.setupToken)}`
    : undefined;

  const emailResult = await sendNewUserCredentialEmail({
    toEmail: created.email,
    name: created.name,
    roleName: created.roleName,
    mode: created.passwordMode,
    password: created.passwordMode === "manual" ? manualPassword : undefined,
    setupLink,
    loginUrl,
  }).catch((err) => ({
    sent: false as const,
    reason: err instanceof Error ? err.message : "Email could not be delivered.",
  }));

  const sheetPasswordValue =
    created.passwordMode === "invite" ? "Pending (Invite Sent)" : manualPassword;
  await pushUserProfileToSheet(created.id, sheetPasswordValue);

  revalidatePath("/dashboard/users");
  revalidatePath("/dashboard/team");

  const label = mode === "team" ? "Team member" : "User";
  if (!emailResult.sent) {
    return {
      ok: true,
      id: created.id,
      message: `${label} created & saved to Sheet, but email could not be sent (${emailResult.reason}).`,
    };
  }
  return {
    ok: true,
    id: created.id,
    message:
      created.passwordMode === "invite"
        ? `${label} created, password setup email sent to ${created.email}, and saved to Sheet.`
        : `${label} created, welcome email sent to ${created.email}, and credentials saved to Sheet.`,
  };
}

export async function saveTeamMemberAction(id: string | null, input: unknown): Promise<ActionResult> {
  try {
    return await handleSaveAccount(id, input, "team");
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function saveUserAction(id: string | null, input: unknown): Promise<ActionResult> {
  try {
    return await handleSaveAccount(id, input, "users");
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
    return { ok: true, message: "User deactivated and updated in Google Sheet." };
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
    return { ok: true, message: "User activated and updated in Google Sheet." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}

export async function deleteUserAction(id: string): Promise<ActionResult> {
  try {
    const auth = await authorize("users.delete");
    if (!auth.ok) return auth;
    await deleteUserAccount(auth.user, id);
    await pushUserProfileToSheet(id);
    revalidatePath("/dashboard/users");
    revalidatePath("/dashboard/team");
    return { ok: true, message: "User soft-deleted from CRM and marked DELETED in Google Sheet." };
  } catch (error) {
    return { ok: false, error: safeError(error) };
  }
}
